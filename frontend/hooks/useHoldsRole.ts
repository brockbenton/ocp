'use client';

import { useQuery } from '@tanstack/react-query';
import { isAddress, parseAbi } from 'viem';
import { publicClient } from '@/lib/chain';
import { CONTRACT_ADDRESS } from '@/lib/constants';

const HAS_ROLE_ABI = parseAbi(['function hasRole(bytes32 role, address account) view returns (bool)']);

/** Whether a wallet holds a registry role: undefined until typed as an address and read. */
export function useHoldsRole(role: `0x${string}`, account: string | undefined) {
  const value = (account ?? '').trim();
  return useQuery({
    queryKey: ['registry', 'role', role, value.toLowerCase()],
    enabled: isAddress(value, { strict: false }),
    staleTime: 30_000,
    queryFn: () =>
      publicClient.readContract({
        address: CONTRACT_ADDRESS,
        abi: HAS_ROLE_ABI,
        functionName: 'hasRole',
        args: [role, value as `0x${string}`],
      }),
  });
}
