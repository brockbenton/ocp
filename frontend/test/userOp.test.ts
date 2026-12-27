import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, encodeEventTopics, parseAbi } from 'viem';
import { assertUserOpSucceeded } from '@/lib/userOp';
import { registryErrorMessage } from '@/lib/registry';
import { encodeErrorResult } from 'viem';
import { REGISTRY_ABI } from '@/lib/registry';

const abi = parseAbi([
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
  'event UserOperationRevertReason(bytes32 indexed userOpHash, address indexed sender, uint256 nonce, bytes revertReason)',
]);
const ENTRY = '0x5ff137d4b0fdcd49dca30c7cf57e578a026d2789' as const;
const SENDER = '0x1111111111111111111111111111111111111111' as const;
const OTHER = '0x2222222222222222222222222222222222222222' as const;
const HASH = `0x${'ab'.repeat(32)}` as const;
const BLOCK = '0x0000000000000000000000000000000000000000000000000000000000000001' as const;

const base = { address: ENTRY, blockHash: BLOCK, blockNumber: BigInt(1), transactionHash: BLOCK, transactionIndex: 0, logIndex: 0, removed: false };

type Topics = [`0x${string}`, ...`0x${string}`[]];
const opEvent = (sender: `0x${string}`, success: boolean) => ({
  ...base,
  topics: encodeEventTopics({ abi, eventName: 'UserOperationEvent', args: { userOpHash: HASH, sender, paymaster: OTHER } }) as Topics,
  data: encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'bool' }, { type: 'uint256' }, { type: 'uint256' }],
    [BigInt(0), success, BigInt(1), BigInt(1)],
  ),
});
const revertEvent = (data: `0x${string}`) => ({
  ...base,
  topics: encodeEventTopics({ abi, eventName: 'UserOperationRevertReason', args: { userOpHash: HASH, sender: SENDER } }) as Topics,
  data: encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [BigInt(0), data]),
});

describe('assertUserOpSucceeded', () => {
  it('passes when the wallet operation succeeded', () => {
    expect(() => assertUserOpSucceeded({ status: 'success', logs: [opEvent(SENDER, true)] }, SENDER)).not.toThrow();
  });

  it('throws when the bundle succeeded but the wallet call reverted, carrying the revert data', () => {
    const data = encodeErrorResult({ abi: REGISTRY_ABI, errorName: 'SameOfficer' });
    let thrown: unknown;
    try {
      assertUserOpSucceeded({ status: 'success', logs: [revertEvent(data), opEvent(SENDER, false)] }, SENDER);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    // The same error text then decodes to a sentence for the officer.
    expect(registryErrorMessage(thrown)).toMatch(/different officer/);
  });

  it("ignores another wallet's operation in the same bundle", () => {
    expect(() => assertUserOpSucceeded({ status: 'success', logs: [opEvent(OTHER, false)] }, SENDER)).not.toThrow();
  });

  it('throws when the bundle transaction itself reverted', () => {
    expect(() => assertUserOpSucceeded({ status: 'reverted', logs: [] }, SENDER)).toThrow('reverted');
  });
});
