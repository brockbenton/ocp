'use client';

import Link from 'next/link';
import MemberTopNav from '@/components/shared/MemberTopNav';
import MobileTabBar from '@/components/shared/MobileTabBar';
import PageContainer from '@/components/shared/PageContainer';
import LoadError from '@/components/shared/LoadError';
import ProposalCard from '@/components/features/governance/ProposalCard';
import { useProposals } from '@/hooks/useGovernance';
import { GOVERNANCE_READY } from '@/lib/constants';

export default function GovernancePage() {
  const { data: proposals, isLoading, error, refetch } = useProposals();

  return (
    <div className="min-h-screen bg-canvas">
      <MemberTopNav active="governance" />
      <PageContainer className="pb-24 pt-8 md:py-12">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="mb-2 text-[30px] font-medium leading-9">Proposals</h1>
            <p className="max-w-xl text-sm leading-5 text-content-secondary">
              Members vote with their Standing. A decision takes about four days: one hour to read a proposal, three days to vote, one day before it runs.
            </p>
          </div>
          {GOVERNANCE_READY && (
            <Link
              href="/governance/new"
              className="inline-flex h-10 items-center rounded bg-content px-4 text-sm font-medium text-canvas transition-colors hover:bg-content-secondary"
            >
              New proposal
            </Link>
          )}
        </div>

        {!GOVERNANCE_READY ? (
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
