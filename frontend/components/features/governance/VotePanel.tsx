'use client';

import { useState } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { Button, Card, Eyebrow } from '@/components/ui';
import { useGovernanceRefresh } from '@/hooks/useGovernance';
import { useGovernorWrite } from '@/hooks/useGovernorWrite';
import { CONTRACT_ADDRESS, GOVERNOR_ADDRESS, TIMELOCK_ADDRESS } from '@/lib/constants';
import { describeAction } from '@/lib/governance/actions';
import { governanceErrorMessage } from '@/lib/governance/errors';
import { formatStanding } from '@/lib/governance/format';
import type { Proposal, ProposalLive } from '@/lib/governance/types';

interface VotePanelProps {
  proposal: Proposal;
  live: ProposalLive;
}

/** OpenZeppelin's `GovernorCountingSimple` support values. */
const CHOICES = [
  { support: 1, label: 'For' },
  { support: 0, label: 'Against' },
  { support: 2, label: 'Abstain' },
] as const;

const CHOICE_NOTE: Record<number, string> = {
  1: 'You want this to happen.',
  0: 'You do not want this to happen.',
  2: 'You are counted toward quorum but take no side.',
};

export default function VotePanel({ proposal, live }: VotePanelProps) {
  const { authenticated, login } = usePrivy();
  const [support, setSupport] = useState<number | null>(null);
  const write = useGovernorWrite();
  const refresh = useGovernanceRefresh();
  const known = { registry: CONTRACT_ADDRESS, governor: GOVERNOR_ADDRESS, timelock: TIMELOCK_ADDRESS };

  if (live.state !== 'Active') return null;

  const shell = (children: React.ReactNode) => (
    <Card className="p-5">
      <Eyebrow className="mb-3">Your vote</Eyebrow>
      {children}
    </Card>
  );

  if (!authenticated) {
    return shell(
      <>
        <p className="text-sm text-content-secondary">Sign in to vote with your Standing.</p>
        <Button className="mt-3" size="sm" onClick={() => login()}>
          Sign in
        </Button>
      </>,
    );
  }
  if (live.hasVoted) return shell(<p className="text-sm text-content-secondary">You voted on this proposal. Votes cannot be changed.</p>);
  if (live.myWeight === null) return shell(<p className="text-sm text-content-secondary">Checking your Standing…</p>);
  if (live.myWeight === BigInt(0)) {
    return shell(
      <p className="text-sm text-content-secondary">
        You had no Standing when voting opened, so you cannot vote on this one. Standing you earn later counts on future proposals.
      </p>,
    );
  }

  const choice = CHOICES.find((c) => c.support === support);
  const weight = formatStanding(live.myWeight);

  const submit = () => {
    if (!choice) return;
    write.mutate(
      {
        functionName: 'castVote',
        args: [proposal.id, choice.support],
        description: `Vote ${choice.label.toUpperCase()} on "${proposal.title}" with ${weight} Standing`,
      },
      { onSuccess: refresh },
    );
  };

  return shell(
    <>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Your vote">
        {CHOICES.map(({ support: value, label }) => (
          <Button
            key={label}
            variant={support === value ? 'primary' : 'outline'}
            size="sm"
            role="radio"
            aria-checked={support === value}
            disabled={write.isPending || write.isSuccess}
            onClick={() => setSupport(value)}
          >
            {label}
          </Button>
        ))}
      </div>

      {choice && (
        <div className="mt-4 rounded border border-line bg-raised p-4 text-sm leading-5" data-testid="vote-preview">
          <p>
            You are voting <strong>{choice.label.toUpperCase()}</strong> on &ldquo;{proposal.title}&rdquo; with{' '}
            <strong className="font-mono">{weight}</strong> Standing.
          </p>
          <p className="mt-1 text-content-secondary">{CHOICE_NOTE[choice.support]} A vote cannot be changed or withdrawn.</p>
          {choice.support === 1 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-content-secondary">
              {proposal.targets.map((target, i) => (
                <li key={i}>{describeAction({ target, value: proposal.values[i], data: proposal.calldatas[i] }, known).text}</li>
              ))}
            </ul>
          )}
          <Button className="mt-4 w-full" disabled={write.isPending || write.isSuccess} onClick={submit}>
            {write.isPending ? 'Waiting for your wallet…' : write.isSuccess ? 'Vote sent. Updating…' : `Sign ${choice.label} vote`}
          </Button>
        </div>
      )}

      {write.error && (
        <p role="alert" className="mt-3 text-sm text-status-neg">
          {governanceErrorMessage(write.error)}
        </p>
      )}
    </>,
  );
}
