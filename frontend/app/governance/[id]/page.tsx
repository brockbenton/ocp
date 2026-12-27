'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import MemberTopNav from '@/components/shared/MemberTopNav';
import MobileTabBar from '@/components/shared/MobileTabBar';
import PageContainer from '@/components/shared/PageContainer';
import LoadError from '@/components/shared/LoadError';
import { Card, Eyebrow } from '@/components/ui';
import ExecutionPanel from '@/components/features/governance/ExecutionPanel';
import VotePanel from '@/components/features/governance/VotePanel';
import StateBadge from '@/components/features/governance/StateBadge';
import TallyBar from '@/components/features/governance/TallyBar';
import { useProposalLive, useProposals } from '@/hooks/useGovernance';
import { useNow } from '@/hooks/useNow';
import { shortenAddress } from '@/lib/address';
import { CONTRACT_ADDRESS, GOVERNANCE_READY, GOVERNOR_ADDRESS, TIMELOCK_ADDRESS } from '@/lib/constants';
import { describeAction } from '@/lib/governance/actions';
import { countdown, formatStanding, formatTime } from '@/lib/governance/format';
import type { Proposal, ProposalLive } from '@/lib/governance/types';

function idFrom(param: string | undefined): bigint | null {
  return param && /^\d+$/.test(param) ? BigInt(param) : null;
}

export default function ProposalPage() {
  const params = useParams<{ id: string }>();
  const id = idFrom(params.id);
  const { data: proposals, isLoading, error, refetch } = useProposals();
  const proposal = proposals?.find((p) => p.id === id);

  return (
    <div className="min-h-screen bg-canvas">
      <MemberTopNav active="governance" />
      <PageContainer className="pb-24 pt-8 md:py-12">
        <Link href="/governance" className="mb-6 inline-block text-sm text-content-secondary hover:text-content">
          ← All proposals
        </Link>
        {!GOVERNANCE_READY ? (
          <p className="py-16 text-center text-sm text-content-secondary">Governance is not set up for this deployment yet.</p>
        ) : error ? (
          <LoadError what="proposal" onRetry={() => void refetch()} />
        ) : isLoading ? (
          <p className="py-16 text-center text-sm text-content-secondary">Reading the proposal from the chain…</p>
        ) : !proposal ? (
          <p className="py-16 text-center text-sm text-content-secondary">No proposal with this id.</p>
        ) : (
          <ProposalDetail proposal={proposal} />
        )}
      </PageContainer>
      <MobileTabBar active="vote" />
    </div>
  );
}

interface ProposalDetailProps {
  proposal: Proposal;
}

function ProposalDetail({ proposal }: ProposalDetailProps) {
  const { data: live, error, refetch } = useProposalLive(proposal);
  const now = useNow();
  const known = { registry: CONTRACT_ADDRESS, governor: GOVERNOR_ADDRESS, timelock: TIMELOCK_ADDRESS };

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[30px] font-medium leading-9">{proposal.title}</h1>
          {live && <StateBadge state={live.state} />}
        </div>
        <p className="mt-2 font-mono text-xs text-content-secondary">Proposed by {shortenAddress(proposal.proposer)}</p>

        {proposal.body && (
          // Plain text on purpose: a proposal's author must not be able to inject markup.
          <p className="mt-6 whitespace-pre-wrap break-words text-[15px] leading-6 text-content">{proposal.body}</p>
        )}

        <h2 className="mb-3 mt-10 text-base font-medium">What happens if it passes</h2>
        <ol className="space-y-2">
          {proposal.targets.map((target, i) => {
            const view = describeAction({ target, value: proposal.values[i], data: proposal.calldatas[i] }, known);
            return (
              <li key={i}>
                <Card className="flex gap-3 p-4">
                  <span className="font-mono text-xs text-content-secondary">{i + 1}</span>
                  <p className={view.recognized ? 'text-sm leading-5' : 'text-sm leading-5 text-status-warn'}>{view.text}</p>
                </Card>
              </li>
            );
          })}
        </ol>
      </div>

      <aside className="space-y-4">
        <Card className="p-5">
          <Eyebrow className="mb-3">Votes</Eyebrow>
          {error ? (
            <div role="alert" className="text-sm text-status-neg">
              Couldn&apos;t read the votes.{' '}
              <button type="button" className="underline" onClick={() => void refetch()}>
                Retry
              </button>
            </div>
          ) : live ? (
            <TallyBar live={live} />
          ) : (
            <p className="text-sm text-content-secondary">Loading…</p>
          )}
        </Card>
        {live && <VotePanel proposal={proposal} live={live} />}
        {live && <ExecutionPanel proposal={proposal} live={live} />}
        <Card className="p-5">
          <Eyebrow className="mb-3">Timeline</Eyebrow>
          <Timeline proposal={proposal} live={live} now={now} />
        </Card>
        {live?.myWeight != null && (
          <Card className="p-5">
            <Eyebrow className="mb-2">Your vote counts as</Eyebrow>
            <p className="font-mono text-2xl">{formatStanding(live.myWeight)}</p>
            <p className="mt-1 text-xs text-content-secondary">Your Standing when voting opened.</p>
          </Card>
        )}
      </aside>
    </div>
  );
}

interface TimelineProps {
  proposal: Proposal;
  live: ProposalLive | undefined;
  now: number;
}

function Timeline({ proposal, live, now }: TimelineProps) {
  const rows: { label: string; time: number; note?: string }[] = [
    { label: 'Voting opens', time: proposal.voteStart, note: proposal.voteStart > now ? `in ${countdown(proposal.voteStart, now)}` : undefined },
    { label: 'Voting closes', time: proposal.voteEnd, note: proposal.voteEnd > now ? `in ${countdown(proposal.voteEnd, now)}` : undefined },
  ];
  if (live && live.eta > 0) {
    rows.push({ label: 'Can run', time: live.eta, note: live.eta > now ? `in ${countdown(live.eta, now)}` : 'now' });
  }
  return (
    <dl className="space-y-3 text-sm">
      {rows.map((row) => (
        <div key={row.label}>
          <dt className="text-content-secondary">{row.label}</dt>
          <dd className="font-mono">
            {formatTime(row.time)}
            {row.note && <span className="text-content-secondary"> · {row.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
