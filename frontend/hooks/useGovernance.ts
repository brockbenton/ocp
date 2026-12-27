'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { GOVERNANCE_READY, GOVERNOR_ADDRESS } from '@/lib/constants';
import { publicClient } from '@/lib/chain';
import { GOVERNOR_ABI } from '@/lib/governor';
import { queryKeys } from '@/lib/api/queryKeys';
import { fetchProposalLive, fetchProposals } from '@/lib/governance/read';
import { isFinal } from '@/lib/governance/proposals';
import type { Proposal } from '@/lib/governance/types';
import { useWalletAddress } from '@/hooks/useProfile';

const LIVE_REFRESH_MS = 15_000;
const LIST_REFRESH_MS = 60_000;

export function useProposals() {
  return useQuery({
    queryKey: queryKeys.proposals(),
    queryFn: fetchProposals,
    enabled: GOVERNANCE_READY,
    refetchInterval: LIST_REFRESH_MS,
  });
}

/** Live numbers for a proposal. Polls while the proposal can still change. */
export function useProposalLive(proposal: Proposal | undefined) {
  const viewer = useWalletAddress() as `0x${string}` | undefined;
  return useQuery({
    queryKey: queryKeys.proposalLive(proposal?.id.toString(), viewer),
    queryFn: () => fetchProposalLive(proposal!, viewer),
    enabled: !!proposal && GOVERNANCE_READY,
    refetchInterval: (query) => (query.state.data && isFinal(query.state.data.state) ? false : LIVE_REFRESH_MS),
  });
}

/** Refreshes governance reads after a transaction, and again shortly after, since the RPC node
 *  that served the receipt may not be the one that answers the next read. */
export function useGovernanceRefresh() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.governance() });
    refresh();
    setTimeout(refresh, 3_000);
  }, [queryClient]);
}

/** Whether the connected wallet has enough Standing to create a proposal. */
export function useProposerEligibility() {
  const viewer = useWalletAddress() as `0x${string}` | undefined;
  return useQuery({
    queryKey: queryKeys.proposerEligibility(viewer),
    enabled: GOVERNANCE_READY && !!viewer,
    refetchInterval: LIST_REFRESH_MS,
    queryFn: async () => {
      const governor = { address: GOVERNOR_ADDRESS!, abi: GOVERNOR_ABI } as const;
      const block = await publicClient.getBlock();
      // Proposing checks Standing at the moment just before the proposal's block.
      const [threshold, standing] = await Promise.all([
        publicClient.readContract({ ...governor, functionName: 'proposalThreshold' }),
        publicClient.readContract({ ...governor, functionName: 'getVotes', args: [viewer!, block.timestamp - BigInt(1)] }),
      ]);
      return { threshold, standing };
    },
  });
}
