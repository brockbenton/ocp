import { describe, it, expect, vi, beforeEach } from 'vitest';

const chain = vi.hoisted(() => ({ receiptStatus: 'success' as 'success' | 'reverted' }));

vi.mock('../src/lib/contract', () => ({
  publicClient: { waitForTransactionReceipt: async () => ({ status: chain.receiptStatus }) },
  relayWalletClient: { writeContract: async () => '0xmint' },
  relayAccount: { address: '0x2222222222222222222222222222222222222222' },
  chain: {},
}));

import { mintOnChain } from '../src/services/relay.service';

beforeEach(() => {
  chain.receiptStatus = 'success';
});

describe('transaction confirmation', () => {
  const send = () => mintOnChain('0x3333333333333333333333333333333333333333', '1');

  it('returns the hash when the receipt succeeded', async () => {
    await expect(send()).resolves.toBe('0xmint');
  });

  it('throws when a mined mint reverted', async () => {
    chain.receiptStatus = 'reverted';
    await expect(send()).rejects.toThrow('mint reverted on-chain');
  });
});
