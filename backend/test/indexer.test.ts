import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import request from 'supertest';

const OFFICER = '0x1111111111111111111111111111111111111111';
const CREATOR = '0x2222222222222222222222222222222222222222';
const CLOSER = '0x3333333333333333333333333333333333333333';

const chain = vi.hoisted(() => ({
  failReads: false,
  failId: null as string | null,
  sessions: new Map<string, { signOff: string; closer: string | null; name: string }>(),
}));

vi.mock('../src/services/standing.service', () => ({
  standingsOf: async (a: string[]) => new Map(a.map((x) => [x.toLowerCase(), 0n] as const)),
  formatStanding: () => '0',
}));
vi.mock('@privy-io/server-auth', () => ({
  PrivyClient: class {
    async getUser() {
      return {
        id: 'did:privy:officer',
        linkedAccounts: [{ type: 'smart_wallet', smartWalletType: 'coinbase_smart_wallet', address: '0x1111111111111111111111111111111111111111' }],
      };
    }
    async getUsers() {
      return [];
    }
  },
}));
vi.mock('../src/services/onchain.service', () => ({
  hasAdminRoleOnChain: async () => true,
  tokenBalanceOnChain: async () => 0n,
  readSessionOnChain: async (id: string) => {
    if (chain.failReads || chain.failId === id) throw new Error('RPC unavailable');
    const s = chain.sessions.get(id);
    if (!s) return null;
    return {
      date: new Date('2026-12-01T18:00:00Z'),
      name: s.name,
      semester: 'Fall 2026',
      maxAttendees: 80,
      minted: 5,
      open: s.signOff === 'OPEN',
      signOff: s.signOff,
      closer: s.closer,
    };
  },
}));

import prisma from '../src/lib/prisma';
import { publicClient } from '../src/lib/contract';
import { currentRegistry } from '../src/lib/session';
import { indexOnce, resetStartCheck } from '../src/services/indexer.service';
import { buildMemberStats } from '../src/services/stats.service';
import { createApp } from '../src/app';

const app = createApp();
const IDS = ['987101', '987102', '987103'];
const log = (eventName: string, sessionId: string, extra: object = {}) => ({ eventName, args: { sessionId: BigInt(sessionId), ...extra } });

const cleanUp = async () => {
  await prisma.session.deleteMany({ where: { registryAddress: currentRegistry(), sessionIdOnchain: { in: IDS } } });
  await prisma.indexerCursor.deleteMany({ where: { registryAddress: currentRegistry() } });
};

beforeEach(async () => {
  await cleanUp();
  chain.sessions.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetStartCheck();
});
afterAll(cleanUp);

function stubChain(head: number, logs: unknown[]) {
  vi.spyOn(publicClient, 'getBlockNumber').mockResolvedValue(BigInt(head));
  return vi.spyOn(publicClient, 'getLogs').mockResolvedValue(logs as never);
}

describe('session indexer', () => {
  it('lists sessions the chain reports, with creator and closer, though no client told it', async () => {
    chain.sessions.set('987101', { signOff: 'OPEN', closer: null, name: 'Open one' });
    chain.sessions.set('987102', { signOff: 'PENDING', closer: CLOSER, name: 'Pending one' });
    vi.stubEnv('REGISTRY_START_BLOCK', '100');
    stubChain(150, [log('SessionCreated', '987101', { createdBy: CREATOR }), log('SessionCreated', '987102', { createdBy: CREATOR }), log('SessionClosed', '987102', { closer: CLOSER })]);

    expect(await indexOnce()).toBe(2);

    const all = await request(app).get('/api/v1/sessions').set('Authorization', 'Bearer t');
    const rows = (all.body.data as { sessionId: string }[]).filter((r) => IDS.includes(r.sessionId));
    expect(rows).toHaveLength(2);
    const pending = await request(app).get('/api/v1/sessions?state=pending').set('Authorization', 'Bearer t');
    const row = pending.body.data.find((r: { sessionId: string }) => r.sessionId === '987102');
    expect(row).toMatchObject({
      sessionId: '987102',
      name: 'Pending one',
      state: 'pending',
      createdBy: CREATOR,
      closer: CLOSER,
      maxAttendees: 80,
      minted: 5,
      attendeeCount: 0,
      semester: 'Fall 2026',
    });
    expect(pending.body.data.some((r: { sessionId: string }) => r.sessionId === '987101')).toBe(false);
  });

  it('picks up where it left off and keeps the creator when a later event touches the session', async () => {
    chain.sessions.set('987103', { signOff: 'OPEN', closer: null, name: 'Later' });
    vi.stubEnv('REGISTRY_START_BLOCK', '100');
    stubChain(120, [log('SessionCreated', '987103', { createdBy: CREATOR })]);
    await indexOnce();

    chain.sessions.set('987103', { signOff: 'CONFIRMED', closer: CLOSER, name: 'Later' });
    const getLogs = stubChain(130, [log('SessionConfirmed', '987103')]);
    await indexOnce();

    expect(getLogs.mock.calls[0][0]).toMatchObject({ fromBlock: BigInt(121), toBlock: BigInt(130) });
    const row = await prisma.session.findFirstOrThrow({ where: { registryAddress: currentRegistry(), sessionIdOnchain: '987103' } });
    expect(row).toMatchObject({ signOffStatus: 'CONFIRMED', closer: CLOSER, createdBy: CREATOR });
  });

  it('skips a session it cannot read so the rest of the range is still indexed', async () => {
    chain.sessions.set('987102', { signOff: 'OPEN', closer: null, name: 'Readable' });
    vi.stubEnv('REGISTRY_START_BLOCK', '100');
    stubChain(110, [log('SessionCreated', '987101', { createdBy: CREATOR }), log('SessionCreated', '987102', { createdBy: CREATOR })]);

    // Reading 987101 fails; 987102 must still be stored and the cursor must still move.
    chain.failId = '987101';
    try {
      expect(await indexOnce()).toBe(1);
    } finally {
      chain.failId = null;
    }
    expect(await prisma.session.findFirst({ where: { registryAddress: currentRegistry(), sessionIdOnchain: '987102' } })).not.toBeNull();
    const cursor = await prisma.indexerCursor.findUniqueOrThrow({ where: { registryAddress: currentRegistry() } });
    expect(cursor.lastBlock).toBe(BigInt(110));
  });

  it('reads history once when a start block is configured after a head cursor was made', async () => {
    vi.stubEnv('REGISTRY_START_BLOCK', '');
    stubChain(500, []);
    await indexOnce();

    chain.sessions.set('987101', { signOff: 'OPEN', closer: null, name: 'Old' });
    vi.stubEnv('REGISTRY_START_BLOCK', '100');
    resetStartCheck(); // a restart
    const getLogs = stubChain(510, [log('SessionCreated', '987101', { createdBy: CREATOR })]);
    await indexOnce();

    expect(getLogs.mock.calls[0][0]).toMatchObject({ fromBlock: BigInt(100) });
    expect(await prisma.session.findFirst({ where: { registryAddress: currentRegistry(), sessionIdOnchain: '987101' } })).not.toBeNull();
  });

  it('starts at the current block when no deployment block is configured', async () => {
    vi.stubEnv('REGISTRY_START_BLOCK', '');
    const getLogs = stubChain(500, []);
    await indexOnce();
    expect(getLogs).not.toHaveBeenCalled();
    const cursor = await prisma.indexerCursor.findUniqueOrThrow({ where: { registryAddress: currentRegistry() } });
    expect(cursor.lastBlock).toBe(BigInt(500));

    // The next poll reads from the block after it, so nothing is skipped from here on.
    const later = stubChain(520, []);
    await indexOnce();
    expect(later.mock.calls[0][0]).toMatchObject({ fromBlock: BigInt(501), toBlock: BigInt(520) });
  });

  it('narrows the block range when the node refuses it', async () => {
    vi.stubEnv('REGISTRY_START_BLOCK', '0');
    vi.spyOn(publicClient, 'getBlockNumber').mockResolvedValue(BigInt(9000));
    const getLogs = vi.spyOn(publicClient, 'getLogs').mockRejectedValueOnce(new Error('range too large')).mockResolvedValue([] as never);
    await indexOnce();
    expect(getLogs.mock.calls[1][0]).toMatchObject({ fromBlock: BigInt(0), toBlock: BigInt(4999) });
    const cursor = await prisma.indexerCursor.findUniqueOrThrow({ where: { registryAddress: currentRegistry() } });
    expect(cursor.lastBlock).toBe(BigInt(9000));
  });

  it('stops counting a confirmed session once governance voids it', async () => {
    chain.sessions.set('987101', { signOff: 'CONFIRMED', closer: CLOSER, name: 'Counted' });
    vi.stubEnv('REGISTRY_START_BLOCK', '100');
    stubChain(110, [log('SessionCreated', '987101', { createdBy: CREATOR })]);
    await indexOnce();
    const before = (await buildMemberStats(false)).totalSessions;

    chain.sessions.set('987101', { signOff: 'VOIDED', closer: CLOSER, name: 'Counted' });
    stubChain(120, [log('SessionVoided', '987101')]);
    await indexOnce();

    expect((await buildMemberStats(false)).totalSessions).toBe(before - 1);
    const voided = await request(app).get('/api/v1/sessions?state=voided').set('Authorization', 'Bearer t');
    expect(voided.body.data.map((r: { sessionId: string }) => r.sessionId)).toContain('987101');
  });

  it('rejects an unknown state filter', async () => {
    expect((await request(app).get('/api/v1/sessions?state=bogus').set('Authorization', 'Bearer t')).status).toBe(400);
  });
});
