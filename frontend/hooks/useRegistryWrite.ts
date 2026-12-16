'use client';

import { useMutation } from '@tanstack/react-query';
import { useSmartWallets } from '@privy-io/react-auth/smart-wallets';
import { encodeFunctionData } from 'viem';
import { CONTRACT_ADDRESS } from '@/lib/constants';
import { publicClient } from '@/lib/chain';
import { REGISTRY_ABI } from '@/lib/contracts/registry';

type OfficerCall =
  | { functionName: 'createSession'; args: readonly [bigint, bigint, string, string, number, string] }
  | { functionName: 'closeSession' | 'confirmSession' | 'rejectSession'; args: readonly [bigint] }
  | { functionName: 'pauseMinting' | 'unpauseMinting'; args?: undefined };

/**
 * Sends one registry call from the signed-in officer's own smart wallet. The club's
 * paymaster sponsors the gas, and nothing here signs on anyone's behalf: Privy shows
 * its confirmation prompt for every call.
 */
export function useRegistryWrite() {
  const { client } = useSmartWallets();
  return useMutation({
    mutationFn: async (call: OfficerCall) => {
      if (!client) throw new Error('Your wallet is still being set up. Wait a moment and try again.');
      const data = encodeFunctionData({
        abi: REGISTRY_ABI,
        functionName: call.functionName,
        args: call.args,
      } as Parameters<typeof encodeFunctionData>[0]);
      const hash = await client.sendTransaction(
        { calls: [{ to: CONTRACT_ADDRESS, data }] },
        { uiOptions: { description: `Registry call: ${call.functionName}`, buttonText: 'Confirm' } },
      );
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error('The transaction reverted.');
      return hash;
    },
  });
}
