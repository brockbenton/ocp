import { formatStanding } from '@/lib/governance/format';
import { leadingOutcome, quorumProgress } from '@/lib/governance/proposals';
import type { ProposalLive } from '@/lib/governance/types';

interface TallyBarProps {
  live: ProposalLive;
}

const SEGMENTS = [
  { key: 'for', label: 'For', bar: 'bg-status-pos' },
  { key: 'against', label: 'Against', bar: 'bg-status-neg' },
  { key: 'abstain', label: 'Abstain', bar: 'bg-status-neutral' },
] as const;

const OUTCOME_TEXT = {
  passing: 'Passing if voting ended now.',
  failing: 'Not passing if voting ended now.',
  'needs-quorum': 'Not enough Standing has voted yet.',
} as const;

export default function TallyBar({ live }: TallyBarProps) {
  const total = live.for + live.against + live.abstain;
  const share = (value: bigint) => (total === BigInt(0) ? 0 : Number((value * BigInt(10_000)) / total) / 100);
  const progress = quorumProgress(live);

  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-sm bg-raised" role="img" aria-label="Vote split">
        {SEGMENTS.map(({ key, bar }) => (
          <div key={key} className={bar} style={{ width: `${share(live[key])}%` }} />
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3 font-mono text-xs">
        {SEGMENTS.map(({ key, label }) => (
          <div key={key}>
            <dt className="text-content-secondary">{label}</dt>
            <dd className="mt-0.5 text-sm text-content">{formatStanding(live[key])}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-sm text-content-secondary">
        {live.quorumUnavailable ? (
          <>Quorum couldn&apos;t be read right now. Reload to try again.</>
        ) : live.quorum === null ? (
          <>Quorum: <span className="font-mono text-content">TBD</span>. It is set from all Standing at the moment voting opens.</>
        ) : (
          <>
            Quorum: <span className="font-mono text-content">{formatStanding(live.for + live.abstain)}</span> of{' '}
            <span className="font-mono text-content">{formatStanding(live.quorum)}</span> Standing
            {progress !== null && ` (${Math.round(progress * 100)}%)`}. For and Abstain count toward it.
          </>
        )}
      </p>
      {live.state === 'Active' && total > BigInt(0) && <p className="mt-1 text-sm text-content-secondary">{OUTCOME_TEXT[leadingOutcome(live)]}</p>}
    </div>
  );
}
