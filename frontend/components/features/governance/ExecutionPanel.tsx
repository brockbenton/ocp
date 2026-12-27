'use client';

import { usePrivy } from '@privy-io/react-auth';
import { Button, Card, Eyebrow } from '@/components/ui';
import { useGovernanceRefresh } from '@/hooks/useGovernance';
import { useGovernorWrite } from '@/hooks/useGovernorWrite';
import { useNow } from '@/hooks/useNow';
import { descriptionHash } from '@/lib/governance/description';
import { governanceErrorMessage } from '@/lib/governance/errors';
import { countdown } from '@/lib/governance/format';
import type { Proposal, ProposalLive } from '@/lib/governance/types';

interface ExecutionPanelProps {
  proposal: Proposal;
  live: ProposalLive;
}

/** After a vote passes: queue it into the Timelock, wait out the delay, then run it. Anyone may do each step. */
export default function ExecutionPanel({ proposal, live }: ExecutionPanelProps) {
  const { authenticated, login } = usePrivy();
  const write = useGovernorWrite();
  const refresh = useGovernanceRefresh();
  const now = useNow();

  if (live.state !== 'Succeeded' && live.state !== 'Queued') return null;

  const args = [proposal.targets, proposal.values, proposal.calldatas, descriptionHash(proposal.description)] as const;
  const queued = live.state === 'Queued';
  const ready = queued && live.eta <= now;

  const run = (functionName: 'queue' | 'execute') =>
    write.mutate(
      { functionName, args, description: `${functionName === 'queue' ? 'Queue' : 'Run'} "${proposal.title}"` },
      { onSuccess: refresh },
    );

  return (
    <Card className="p-5">
      <Eyebrow className="mb-3">{queued ? 'Waiting to run' : 'This passed'}</Eyebrow>
      {!queued && (
        <p className="text-sm text-content-secondary">
          Queuing starts the Timelock&apos;s waiting period, which gives everyone time to react before anything changes. Anyone can queue it.
        </p>
      )}
      {queued && !ready && (
        <p className="text-sm text-content-secondary">
          The Timelock lets it run in <span className="font-mono text-content">{countdown(live.eta, now)}</span>.
        </p>
      )}
      {ready && <p className="text-sm text-content-secondary">The wait is over. Anyone can run it now.</p>}

      {!authenticated ? (
        <Button className="mt-3" size="sm" onClick={() => login()}>
          Sign in
        </Button>
      ) : (
        (!queued || ready) && (
          <Button className="mt-3 w-full" disabled={write.isPending} onClick={() => run(queued ? 'execute' : 'queue')}>
            {write.isPending ? 'Waiting for your wallet…' : queued ? 'Run it' : 'Queue it'}
          </Button>
        )
      )}
      {write.error && (
        <p role="alert" className="mt-3 text-sm text-status-neg">
          {governanceErrorMessage(write.error)}
        </p>
      )}
    </Card>
  );
}
