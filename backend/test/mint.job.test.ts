import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BaseError, ContractFunctionRevertedError } from 'viem';

vi.mock('../src/lib/prisma', () => ({
  default: { checkIn: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() } },
}));
vi.mock('../src/services/relay.service', () => ({
  mintOnChain: vi.fn(),
  getRelayBalanceWei: vi.fn(),
  relayAddress: '0x0000000000000000000000000000000000000042',
}));
vi.mock('../src/services/onchain.service', () => ({ tokenBalanceOnChain: vi.fn() }));

import prisma from '../src/lib/prisma';
import { mintOnChain } from '../src/services/relay.service';
import { tokenBalanceOnChain } from '../src/services/onchain.service';
import { runMintJob, reconcileFailedMint, isBalanceLow, processPendingMints, backoffMs } from '../src/jobs/mint.job';

const DATA = {
  checkInId: 'ci1',
  memberAddress: '0x1111111111111111111111111111111111111111' as `0x${string}`,
  sessionIdOnchain: '3001',
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.checkIn.update).mockResolvedValue(undefined as never);
  vi.mocked(prisma.checkIn.updateMany).mockResolvedValue({ count: 1 } as never);
});

describe('runMintJob (idempotent mint)', () => {
  it('does nothing when the check-in is already CONFIRMED', async () => {
    vi.mocked(prisma.checkIn.findUnique).mockResolvedValue({ mintStatus: 'CONFIRMED' } as never);
    await runMintJob(DATA);
    expect(mintOnChain).not.toHaveBeenCalled();
    expect(tokenBalanceOnChain).not.toHaveBeenCalled();
  });

  it('reconciles to CONFIRMED without re-minting when the token already exists on-chain', async () => {
    vi.mocked(prisma.checkIn.findUnique).mockResolvedValue({ mintStatus: 'PENDING' } as never);
    vi.mocked(tokenBalanceOnChain).mockResolvedValue(1n);
    await runMintJob(DATA);
    expect(mintOnChain).not.toHaveBeenCalled();
    expect(prisma.checkIn.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ mintStatus: 'CONFIRMED' }) }),
    );
  });

  it('mints and records the tx hash when no token exists yet', async () => {
    vi.mocked(prisma.checkIn.findUnique).mockResolvedValue({ mintStatus: 'PENDING' } as never);
    vi.mocked(tokenBalanceOnChain).mockResolvedValue(0n);
    vi.mocked(mintOnChain).mockResolvedValue('0xabc' as `0x${string}`);
    await runMintJob(DATA);
    expect(mintOnChain).toHaveBeenCalledOnce();
    expect(prisma.checkIn.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { txHash: '0xabc', mintStatus: 'CONFIRMED' } }),
    );
  });
});

describe('isBalanceLow', () => {
  it('is true strictly below the threshold', () => {
    expect(isBalanceLow(1n, 2n)).toBe(true);
    expect(isBalanceLow(2n, 2n)).toBe(false);
    expect(isBalanceLow(3n, 2n)).toBe(false);
  });
});

describe('reconcileFailedMint', () => {
  it('marks CONFIRMED when the token actually exists on-chain (no false FAILED)', async () => {
    vi.mocked(tokenBalanceOnChain).mockResolvedValue(1n);
    await reconcileFailedMint(DATA);
    expect(prisma.checkIn.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { mintStatus: 'CONFIRMED' } }),
    );
  });

  it('marks FAILED when no token exists on-chain', async () => {
    vi.mocked(tokenBalanceOnChain).mockResolvedValue(0n);
    await reconcileFailedMint(DATA);
    expect(prisma.checkIn.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { mintStatus: 'FAILED' } }),
    );
  });
});

describe('processPendingMints (Postgres queue)', () => {
  const ROW = {
    id: 'ci1',
    member: { walletAddress: '0x1111111111111111111111111111111111111111' },
    session: { sessionIdOnchain: '3001' },
  };

  it('mints each pending check-in and clears its retry state', async () => {
    vi.mocked(prisma.checkIn.findMany).mockResolvedValue([ROW] as never);
    vi.mocked(prisma.checkIn.findUnique).mockResolvedValue({ mintStatus: 'PENDING' } as never);
    vi.mocked(tokenBalanceOnChain).mockResolvedValue(0n);
    vi.mocked(mintOnChain).mockResolvedValue('0xabc' as never);
    const retries = new Map([['ci1', { attempts: 1, notBefore: 0 }]]);

    expect(await processPendingMints(retries)).toBe(1);
    expect(mintOnChain).toHaveBeenCalledTimes(1);
    expect(retries.size).toBe(0);
  });

  it('keeps a failed mint pending until its backoff passes, then gives up after three tries', async () => {
    vi.mocked(prisma.checkIn.findMany).mockResolvedValue([ROW] as never);
    vi.mocked(prisma.checkIn.findUnique).mockResolvedValue({ mintStatus: 'PENDING' } as never);
    vi.mocked(tokenBalanceOnChain).mockResolvedValue(0n);
    vi.mocked(mintOnChain).mockRejectedValue(new Error('rpc down'));
    const retries = new Map<string, { attempts: number; notBefore: number }>();

    await processPendingMints(retries);
    expect(retries.get('ci1')?.attempts).toBe(1);
    expect(prisma.checkIn.updateMany).not.toHaveBeenCalled();

    retries.set('ci1', { attempts: 2, notBefore: 0 });
    await processPendingMints(retries);
    expect(retries.has('ci1')).toBe(false);
    expect(prisma.checkIn.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { mintStatus: 'FAILED' } }),
    );
  });

  it('skips check-ins that are still waiting out a backoff', async () => {
    vi.mocked(prisma.checkIn.findMany).mockResolvedValue([] as never);
    await processPendingMints(new Map([['ci1', { attempts: 1, notBefore: Date.now() + 60_000 }]]));
    expect(prisma.checkIn.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ mintStatus: 'PENDING', id: { notIn: ['ci1'] } }) }),
    );
  });

  it('backs off exponentially', () => {
    expect([1, 2, 3].map(backoffMs)).toEqual([2000, 4000, 8000]);
  });
});

describe('registry reverts', () => {
  const row = {
    id: 'ci1',
    member: { walletAddress: DATA.memberAddress.toLowerCase() },
    session: { sessionIdOnchain: DATA.sessionIdOnchain },
  };
  const revert = (errorName: string) => {
    const err = new BaseError('reverted');
    // walk() finds the revert in the cause chain, as it does for a viem contract error.
    const cause = Object.create(ContractFunctionRevertedError.prototype) as ContractFunctionRevertedError;
    Object.assign(cause, { data: { errorName, args: [] }, name: 'ContractFunctionRevertedError' });
    (err as { cause: unknown }).cause = cause;
    return err;
  };

  beforeEach(() => {
    vi.mocked(prisma.checkIn.findMany).mockResolvedValue([row] as never);
    vi.mocked(prisma.checkIn.findUnique).mockResolvedValue({ mintStatus: 'PENDING' } as never);
    vi.mocked(tokenBalanceOnChain).mockResolvedValue(0n);
  });

  it.each(['SessionNotOpen', 'SessionDoesNotExist', 'SessionFull', 'InvalidRecipient'])(
    'marks the check-in FAILED at once on %s, with no retry',
    async (name) => {
      vi.mocked(mintOnChain).mockRejectedValue(revert(name));
      const retries = new Map();
      await processPendingMints(retries);
      expect(retries.size).toBe(0);
      expect(prisma.checkIn.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { mintStatus: 'FAILED' } }),
      );
    },
  );

  it('keeps the check-in pending, without spending an attempt, while minting is paused', async () => {
    vi.mocked(mintOnChain).mockRejectedValue(revert('MintingIsPaused'));
    const retries = new Map();
    await processPendingMints(retries);
    expect(retries.get('ci1')).toMatchObject({ attempts: 0 });
    expect(prisma.checkIn.updateMany).not.toHaveBeenCalled();
  });
});

describe('legacy registry rows', () => {
  it('are never picked up for minting on the current registry', async () => {
    vi.mocked(prisma.checkIn.findMany).mockResolvedValue([] as never);
    await processPendingMints(new Map());
    expect(prisma.checkIn.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ session: { registryAddress: '0x0000000000000000000000000000000000000001' } }),
      }),
    );
  });
});
