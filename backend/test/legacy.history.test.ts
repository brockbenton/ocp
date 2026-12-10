import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Standing is irrelevant here; admin stats read it from the registry.
vi.mock('../src/services/standing.service', () => ({
  standingsOf: async (addresses: string[]) => new Map(addresses.map((a) => [a.toLowerCase(), 0n] as const)),
  formatStanding: () => '0',
}));

import prisma from '../src/lib/prisma';
import { currentRegistry } from '../src/lib/session';
import { buildMemberVault, buildPersonalStats, buildAdminOverview, buildMemberStats } from '../src/services/stats.service';

const ALICE = '0x1111111111111111111111111111111111111111';
const LEGACY_REGISTRY = '0x00000000000000000000000000000000000000ff';
// The same on-chain id as a current session: ids repeat across registries.
const SHARED_ID = '3001';
const NOW = Date.parse('2026-07-07T12:00:00Z');

async function cleanUp() {
  await prisma.checkIn.deleteMany({ where: { session: { registryAddress: LEGACY_REGISTRY } } });
  await prisma.session.deleteMany({ where: { registryAddress: LEGACY_REGISTRY } });
}

beforeAll(async () => {
  await cleanUp();
  const session = await prisma.session.create({
    data: {
      registryAddress: LEGACY_REGISTRY,
      sessionIdOnchain: SHARED_ID,
      name: 'Legacy meeting',
      date: new Date('2025-01-15T18:00:00Z'),
      semester: 'Spring 2025',
      onchainStatus: 'CONFIRMED',
    },
  });
  const member = await prisma.member.findUniqueOrThrow({ where: { walletAddress: ALICE } });
  await prisma.checkIn.create({
    data: { memberId: member.id, sessionId: session.id, nonce: 'legacy', mintStatus: 'CONFIRMED', txHash: '0xlegacy' },
  });
});
afterAll(cleanUp);

describe('legacy registry history', () => {
  it('keeps legacy tokens in the vault, tagged, with no metadata URI', async () => {
    const vault = await buildMemberVault(ALICE);
    const legacy = vault.tokens.filter((t) => t.legacy);
    expect(legacy).toHaveLength(1);
    expect(legacy[0]).toMatchObject({
      registryAddress: LEGACY_REGISTRY,
      sessionIdOnchain: SHARED_ID,
      tokenId: `${LEGACY_REGISTRY}:${SHARED_ID}`,
      name: 'Legacy meeting',
      meetingNumber: 1,
      metadataUri: null,
    });
    // The current token with the same id is untouched and distinguishable.
    const current = vault.tokens.filter((t) => t.sessionIdOnchain === SHARED_ID && !t.legacy);
    expect(current).toHaveLength(1);
    expect(current[0].registryAddress).toBe(currentRegistry());
    expect(new Set(vault.tokens.map((t) => t.tokenId)).size).toBe(vault.tokens.length);
  });

  it('does not count legacy sessions in attendance numbers', async () => {
    const stats = await buildPersonalStats(ALICE, NOW);
    expect(stats.totalSessions).toBe(16);
    expect(stats.tokensEarned).toBe(16);
    expect(stats.allTimeAttendancePct).toBe(100);

    expect((await buildAdminOverview(NOW)).totalSessions).toBe(16);
    const { totalSessions, members } = await buildMemberStats(false, NOW);
    expect(totalSessions).toBe(16);
    expect(members.find((m) => m.walletAddress === ALICE)?.tokensEarned).toBe(16);
  });
});
