'use client';

import { useCallback } from 'react';
import { useSmartWallets } from '@privy-io/react-auth/smart-wallets';
import { encodeFunctionData } from 'viem';
import { CONTRACT_ADDRESS } from '@/lib/constants';
import { REGISTRY_ABI } from '@/lib/registry';
import { confirmUserOp } from '@/lib/userOp';

type SessionCall =
  | { functionName: 'createSession'; args: readonly [bigint, bigint, string, string, number, string] }
  | { functionName: 'closeSession' | 'confirmSession' | 'rejectSession'; args: readonly [bigint] }
  | { functionName: 'pauseMinting' | 'unpauseMinting'; args?: undefined };

/**
 * Sends an officer call to the registry from the signed-in officer's smart wallet. The
 * paymaster covers gas. Resolves to the transaction hash once the operation is included and has succeeded:
 * a call that reverts inside the wallet's operation throws, with the revert data attached.
 * The backend never sends these: it only reads the result.
 */
export function useOfficerActions() {
  const { client } = useSmartWallets();

  return useCallback(
    async (call: SessionCall): Promise<`0x${string}`> => {
      if (!client) throw new Error('Your wallet is still being set up. Try again in a moment.');
      const data = encodeFunctionData({ abi: REGISTRY_ABI, ...call } as Parameters<typeof encodeFunctionData>[0]);
      const hash = await client.sendTransaction({ to: CONTRACT_ADDRESS, data, value: BigInt(0) });
      await confirmUserOp(hash, client.account.address);
      return hash;
    },
    [client],
  );
}
