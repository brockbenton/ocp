import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { parseUnits } from 'viem';

import { createApp } from '../src/app';
import { publicClient } from '../src/lib/contract';
import { clearLeaderboardCache, getLeaderboard } from '../src/services/leaderboard.service';
import { clearStandingCache, formatStanding } from '../src/services/standing.service';
import prisma from '../src/lib/prisma';

const ALICE = '0x1111111111111111111111111111111111111111';
const BOB = '0x2222222222222222222222222222222222222222';
const CAROL = '0x3333333333333333333333333333333333333333';
const app = createApp();

const standings = new Map<string, bigint>();
const fixed = (n: string) => parseUnits(n, 18);
let reads: string[] = [];
let down = false;
let multicalls = 0;

beforeEach(() => {
  clearStandingCache();
  clearLeaderboardCache();
  standings.clear();
  reads = [];
  down = false;
  const read = (address: string) => {
    reads.push(address.toLowerCase());
    if (down) throw new Error('RPC unavailable');
    return standings.get(address.toLowerCase()) ?? 0n;
  };
  vi.spyOn(publicClient, 'readContract').mockImplementation((async (params: { args: [string] }) => read(params.args[0])) as never);
  multicalls = 0;
  vi.spyOn(publicClient, 'multicall').mockImplementation((async (params: { contracts: { args: [string] }[] }) => {
    multicalls++;
    return params.contracts.map((c) => read(c.args[0]));
  }) as never);
});
afterEach(() => vi.restoreAllMocks());

describe('GET /api/v1/members (leaderboard)', () => {
  it('ranks by Standing, not by attendance count, and shares a rank on a tie', async () => {
    standings.set(ALICE, fixed('9.5'));
    standings.set(BOB, fixed('30'));
    standings.set(CAROL, fixed('9.5'));
    const res = await request(app).get('/api/v1/members');
    expect(res.status).toBe(200);
    const rows = res.body.data.members as { rank: number; walletAddress: string; standing: string; standingFormatted: string }[];
    const ranked = rows.filter((r) => [ALICE, BOB, CAROL].includes(r.walletAddress));
    expect(ranked.map((r) => [r.walletAddress, r.rank])).toEqual([
      [BOB, 1],
      [ALICE, 2],
      [CAROL, 2],
    ]);
    expect(ranked[0]).toMatchObject({ standing: fixed('30').toString(), standingFormatted: '30' });
    // Everything else is listed below with the registry's value, zero here.
    expect(rows.slice(-1)[0].standing).toBe('0');
  });

  it('carries no PII and no legacy tier fields', async () => {
    const res = await request(app).get('/api/v1/members');
    const keys = new Set(res.body.data.members.flatMap((m: object) => Object.keys(m)));
    expect([...keys].sort()).toEqual(['attendances', 'lastSeen', 'rank', 'standing', 'standingFormatted', 'walletAddress']);
    expect(JSON.stringify(res.body).includes('@')).toBe(false);
  });

  it('fails with 503 instead of ranking on a guess when the chain is unreachable', async () => {
    down = true;
    const res = await request(app).get('/api/v1/members');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CHAIN_UNAVAILABLE');
  });

  it('lists only members who hold a token on the current registry', async () => {
    const outsider = await prisma.member.create({ data: { walletAddress: '0x00000000000000000000000000000000000000aa' } });
    try {
      standings.set(outsider.walletAddress, fixed('99'));
      const res = await request(app).get('/api/v1/members');
      expect(res.body.data.members.map((m: { walletAddress: string }) => m.walletAddress)).not.toContain(outsider.walletAddress);
    } finally {
      await prisma.member.delete({ where: { id: outsider.id } });
    }
  });
});

describe('leaderboard cost', () => {
  it('reads every member in one multicall and serves repeat requests from cache', async () => {
    standings.set(ALICE, fixed('5'));
    expect((await request(app).get('/api/v1/members')).status).toBe(200);
    const firstReads = reads.length;
    expect(multicalls).toBe(1);
    expect(firstReads).toBeGreaterThan(1);
    await request(app).get('/api/v1/members');
    await request(app).get('/api/v1/members');
    expect(multicalls).toBe(1);
    expect(reads.length).toBe(firstReads);
  });

  it('serves the last ranking while the chain is down, then fails once it is too old', async () => {
    standings.set(ALICE, fixed('5'));
    const now = Date.now();
    const first = await getLeaderboard(now);
    down = true;
    clearStandingCache();
    expect(await getLeaderboard(now + 2 * 60_000)).toEqual(first);
    expect(multicalls).toBeGreaterThan(1);
    await expect(getLeaderboard(now + 11 * 60_000)).rejects.toThrow('RPC unavailable');
  });
});

describe('GET /api/v1/members/:address/standing', () => {
  it('returns the registry value and caches it briefly', async () => {
    standings.set(ALICE, fixed('19.5'));
    const first = await request(app).get(`/api/v1/members/${ALICE}/standing`);
    expect(first.body.data).toEqual({ walletAddress: ALICE, standing: fixed('19.5').toString(), standingFormatted: '19.5' });
    await request(app).get(`/api/v1/members/${ALICE}/standing`);
    expect(reads).toEqual([ALICE]);
  });

  it('does not cache a failed read', async () => {
    down = true;
    expect((await request(app).get(`/api/v1/members/${BOB}/standing`)).status).toBe(503);
    down = false;
    standings.set(BOB, fixed('10'));
    const ok = await request(app).get(`/api/v1/members/${BOB}/standing`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.standingFormatted).toBe('10');
  });

  it('rejects an invalid address', async () => {
    expect((await request(app).get('/api/v1/members/nope/standing')).status).toBe(400);
  });
});

describe('formatStanding', () => {
  it('formats 18-decimal fixed point', () => {
    expect(formatStanding(fixed('376.25'))).toBe('376.25');
    expect(formatStanding(0n)).toBe('0');
  });
});
