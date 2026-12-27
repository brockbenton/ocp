import { Badge } from '@/components/ui';
import type { BadgeProps } from '@/components/ui/Badge';
import type { ProposalState } from '@/lib/governance/types';

interface StateBadgeProps {
  state: ProposalState;
}

const TONES: Record<ProposalState, NonNullable<BadgeProps['tone']>> = {
  Pending: 'neutral',
  Active: 'info',
  Succeeded: 'pos',
  Queued: 'warn',
  Executed: 'pos',
  Defeated: 'neg',
  Expired: 'neg',
  Canceled: 'neutral',
};

const LABELS: Record<ProposalState, string> = {
  Pending: 'Opens soon',
  Active: 'Voting',
  Succeeded: 'Passed',
  Queued: 'Waiting to run',
  Executed: 'Done',
  Defeated: 'Did not pass',
  Expired: 'Expired',
  Canceled: 'Canceled',
};

export default function StateBadge({ state }: StateBadgeProps) {
  return <Badge tone={TONES[state]}>{LABELS[state]}</Badge>;
}
