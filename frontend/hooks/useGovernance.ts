'use client';

import { useQuery } from '@tanstack/react-query';
import { GOVERNOR_ADDRESS } from '@/lib/constants';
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
    enabled: !!GOVERNOR_ADDRESS,
    refetchInterval: LIST_REFRESH_MS,
  });
}

/** Live numbers for a proposal. Polls while the proposal can still change. */
export function useProposalLive(proposal: Proposal | undefined) {
  const viewer = useWalletAddress() as `0x${string}` | undefined;
  return useQuery({
    queryKey: queryKeys.proposalLive(proposal?.id.toString(), viewer),
    queryFn: () => fetchProposalLive(proposal!, viewer),
    enabled: !!proposal && !!GOVERNOR_ADDRESS,
    refetchInterval: (query) => (query.state.data && isFinal(query.state.data.state) ? false : LIVE_REFRESH_MS),
  });
}
