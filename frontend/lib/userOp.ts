import { parseAbi, parseEventLogs, type Hex, type TransactionReceipt } from 'viem';
import { publicClient } from '@/lib/chain';

const ENTRY_POINT_ABI = parseAbi([
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
  'event UserOperationRevertReason(bytes32 indexed userOpHash, address indexed sender, uint256 nonce, bytes revertReason)',
]);

/**
 * A smart wallet's call is wrapped in a bundler transaction that succeeds even when the call
 * inside it reverts; the failure is only recorded in the EntryPoint's logs. This throws unless
 * the wallet's own operation succeeded, carrying the revert data so errors can be decoded.
 */
export function assertUserOpSucceeded(receipt: Pick<TransactionReceipt, 'status' | 'logs'>, sender: string): void {
  if (receipt.status !== 'success') throw new Error('The transaction reverted.');
  const logs = parseEventLogs({ abi: ENTRY_POINT_ABI, logs: receipt.logs });
  const mine = logs.find((l) => l.eventName === 'UserOperationEvent' && l.args.sender.toLowerCase() === sender.toLowerCase());
  // No EntryPoint event means there is nothing to check; the receipt status was already success.
  if (!mine || mine.eventName !== 'UserOperationEvent' || mine.args.success) return;
  const reason = logs.find(
    (l) => l.eventName === 'UserOperationRevertReason' && l.args.userOpHash === mine.args.userOpHash,
  );
  const data: Hex | undefined = reason && reason.eventName === 'UserOperationRevertReason' ? reason.args.revertReason : undefined;
  throw new Error(`The action reverted${data && data !== '0x' ? `: ${data}` : ''}`);
}

/** Waits for the bundler transaction and confirms the wallet's operation inside it succeeded. */
export async function confirmUserOp(hash: `0x${string}`, sender: string): Promise<TransactionReceipt> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assertUserOpSucceeded(receipt, sender);
  return receipt;
}
