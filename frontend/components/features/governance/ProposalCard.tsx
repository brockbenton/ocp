import Link from 'next/link';
import { Card } from '@/components/ui';
import StateBadge from '@/components/features/governance/StateBadge';
import { useProposalLive } from '@/hooks/useGovernance';
import { useNow } from '@/hooks/useNow';
import { countdown, formatStanding } from '@/lib/governance/format';
import type { Proposal } from '@/lib/governance/types';

interface ProposalCardProps {
  proposal: Proposal;
}

export default function ProposalCard({ proposal }: ProposalCardProps) {
  const { data: live } = useProposalLive(proposal);
  const now = useNow(30_000);

  let when = '';
  if (live?.state === 'Pending') when = `Voting opens in ${countdown(proposal.voteStart, now)}`;
  else if (live?.state === 'Active') when = `Voting closes in ${countdown(proposal.voteEnd, now)}`;
  else if (live?.state === 'Queued') when = live.eta > now ? `Runs in ${countdown(live.eta, now)}` : 'Ready to run';

  return (
    <Link href={`/governance/${proposal.id.toString()}`} className="block">
      <Card className="p-5 transition-colors hover:bg-raised">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-lg font-medium leading-6 text-content">{proposal.title}</h2>
          {live && <StateBadge state={live.state} />}
        </div>
        <p className="mt-2 font-mono text-xs text-content-secondary">
          {[when, live && `${formatStanding(live.for)} for · ${formatStanding(live.against)} against`].filter(Boolean).join(' · ')}
        </p>
      </Card>
    </Link>
  );
}
