'use client';

import { useMutation } from '@tanstack/react-query';
import { useSmartWallets } from '@privy-io/react-auth/smart-wallets';
import { encodeFunctionData } from 'viem';
import { GOVERNOR_ADDRESS } from '@/lib/constants';
import { publicClient } from '@/lib/chain';
import { GOVERNOR_ABI } from '@/lib/governor';

type Actions = readonly [readonly `0x${string}`[], readonly bigint[], readonly `0x${string}`[]];

export type GovernorCall =
  | { functionName: 'castVote'; args: readonly [bigint, number]; description: string }
  | { functionName: 'propose'; args: readonly [...Actions, string]; description: string }
  | { functionName: 'queue' | 'execute'; args: readonly [...Actions, `0x${string}`]; description: string };

/**
 * Sends one Governor call from the member's own smart wallet (the paymaster pays gas) and
 * resolves to the receipt. `description` is the sentence Privy shows in its confirmation.
 * Nothing here signs for anyone: every call needs the member's own approval.
 */
export function useGovernorWrite() {
  const { client } = useSmartWallets();
  return useMutation({
    mutationFn: async ({ description, ...call }: GovernorCall) => {
      if (!client || !GOVERNOR_ADDRESS) throw new Error('Your wallet is still being set up. Try again in a moment.');
      const data = encodeFunctionData({ abi: GOVERNOR_ABI, ...call } as Parameters<typeof encodeFunctionData>[0]);
      const hash = await client.sendTransaction(
        { to: GOVERNOR_ADDRESS, data, value: BigInt(0) },
        { uiOptions: { description, buttonText: 'Confirm' } },
      );
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error('The transaction reverted.');
      return receipt;
    },
  });
}
