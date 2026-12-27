'use client';

import MemberTopNav from '@/components/shared/MemberTopNav';
import MobileTabBar from '@/components/shared/MobileTabBar';
import PageContainer from '@/components/shared/PageContainer';
import LoadError from '@/components/shared/LoadError';
import ProposalCard from '@/components/features/governance/ProposalCard';
import { useProposals } from '@/hooks/useGovernance';
import { GOVERNOR_ADDRESS } from '@/lib/constants';

export default function GovernancePage() {
  const { data: proposals, isLoading, error, refetch } = useProposals();

  return (
    <div className="min-h-screen bg-canvas">
      <MemberTopNav active="governance" />
      <PageContainer className="pb-24 pt-8 md:py-12">
        <h1 className="mb-2 text-[30px] font-medium leading-9">Proposals</h1>
        <p className="mb-8 max-w-xl text-sm leading-5 text-content-secondary">
          Members vote with their Standing. A decision takes about four days: one hour to read a proposal, three days to vote, one day before it runs.
        </p>

        {!GOVERNOR_ADDRESS ? (
          <p className="py-16 text-center text-sm text-content-secondary">Governance is not set up for this deployment yet.</p>
        ) : error ? (
          <LoadError what="proposals" onRetry={() => void refetch()} />
        ) : isLoading ? (
          <p className="py-16 text-center text-sm text-content-secondary">Reading proposals from the chain…</p>
        ) : !proposals?.length ? (
          <p className="py-16 text-center text-sm text-content-secondary">No proposals yet.</p>
        ) : (
          <ul className="space-y-3">
            {proposals.map((proposal) => (
              <li key={proposal.id.toString()}>
                <ProposalCard proposal={proposal} />
              </li>
            ))}
          </ul>
        )}
      </PageContainer>
      <MobileTabBar active="vote" />
    </div>
  );
}
