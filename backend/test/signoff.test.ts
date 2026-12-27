import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

vi.mock('../src/services/standing.service', () => ({
  standingsOf: async (addresses: string[]) => new Map(addresses.map((a) => [a.toLowerCase(), 0n] as const)),
  formatStanding: () => '0',
}));

const chain = vi.hoisted(() => ({ signOff: 'OPEN' as 'OPEN' | 'PENDING' | 'CONFIRMED' | 'REJECTED' }));
const otherSession = async (id: string) => {
  const { default: db } = await import('../src/lib/prisma');
  const row = await db.session.findFirst({ where: { sessionIdOnchain: id }, orderBy: { createdAt: 'desc' } });
  return { signOff: row?.signOffStatus ?? 'OPEN' };
};
vi.mock('../src/services/onchain.service', () => ({
  // Other test files share this database: leave their sessions exactly as they are.
  readSessionOnChain: async (id: string) => ({
    ...(id === '987001' ? {} : await otherSession(id)),
    date: new Date('2026-07-01T18:00:00Z'),
    name: 'Sign-off test',
    semester: 'Spring 2026',
    maxAttendees: 50,
    minted: 0,
    open: chain.signOff === 'OPEN',
    signOff: id === '987001' ? chain.signOff : (await otherSession(id)).signOff,
    closer: null,
  }),
  hasAdminRoleOnChain: async () => false,
  tokenBalanceOnChain: async () => 0n,
}));

import prisma from '../src/lib/prisma';
import { currentRegistry, mirrorSession } from '../src/lib/session';
import { syncSignOffs } from '../src/jobs/signoff.job';
import { buildMemberStats } from '../src/services/stats.service';

const ID = '987001';

const countedSessions = async () => (await buildMemberStats(false, Date.parse('2026-07-07T12:00:00Z'))).totalSessions;
const row = () => prisma.session.findFirstOrThrow({ where: { registryAddress: currentRegistry(), sessionIdOnchain: ID } });
const cleanUp = () => prisma.session.deleteMany({ where: { registryAddress: currentRegistry(), sessionIdOnchain: ID } });

beforeAll(cleanUp);
afterAll(cleanUp);

describe('officer sign-off in attendance stats', () => {
  it('does not count a session until two officers have confirmed it', async () => {
    const before = await countedSessions();

    chain.signOff = 'OPEN';
    await mirrorSession(ID);
    expect((await row()).signOffStatus).toBe('OPEN');
    expect(await countedSessions()).toBe(before);

    chain.signOff = 'PENDING';
    await syncSignOffs();
    expect((await row()).signOffStatus).toBe('PENDING');
    expect(await countedSessions()).toBe(before);

    chain.signOff = 'CONFIRMED';
    await syncSignOffs();
    expect((await row()).signOffStatus).toBe('CONFIRMED');
    expect(await countedSessions()).toBe(before + 1);
  });

  it('stops re-reading a session once its sign-off is final', async () => {
    chain.signOff = 'REJECTED';
    await syncSignOffs();
    expect((await row()).signOffStatus).toBe('CONFIRMED');
  });

  it('never counts a rejected session', async () => {
    await cleanUp();
    chain.signOff = 'REJECTED';
    await mirrorSession(ID);
    expect((await row()).signOffStatus).toBe('REJECTED');
    const before = await countedSessions();
    await cleanUp();
    expect(await countedSessions()).toBe(before);
  });
});
