import { PROPOSAL_STATES, type ProposalLive, type ProposalState } from './types';

const PROPOSER_SUFFIX = /\n?#proposer=0x[0-9a-fA-F]{40}\s*$/;

/**
 * Splits a description into a title and body. Proposals are written as "# Title" then the
 * body; the `#proposer=` suffix that stops front-running is not part of what people read.
 */
export function splitDescription(description: string): { title: string; body: string } {
  const text = description.replace(PROPOSER_SUFFIX, '').trim();
  const [first = '', ...rest] = text.split('\n');
  const title = first.replace(/^#+\s*/, '').trim() || 'Untitled proposal';
  return { title, body: rest.join('\n').trim() };
}

export function proposalStateName(index: number): ProposalState {
  return PROPOSAL_STATES[index] ?? 'Pending';
}

/** States where nothing more can happen to the proposal. */
export function isFinal(state: ProposalState): boolean {
  return state === 'Canceled' || state === 'Defeated' || state === 'Expired' || state === 'Executed';
}

/**
 * Quorum counts For and Abstain votes (OpenZeppelin's counting). It is only knowable once
 * the snapshot has passed, so it is `null` until then.
 */
export function quorumProgress(live: Pick<ProposalLive, 'for' | 'abstain' | 'quorum'>): number | null {
  if (live.quorum === null || live.quorum === BigInt(0)) return null;
  const counted = live.for + live.abstain;
  return Math.min(1, Number((counted * BigInt(10_000)) / live.quorum) / 10_000);
}

/** The passing rule, so the page can say what would happen if voting ended now. */
export function leadingOutcome(live: Pick<ProposalLive, 'for' | 'against' | 'abstain' | 'quorum'>): 'passing' | 'failing' | 'needs-quorum' {
  if (live.quorum !== null && live.for + live.abstain < live.quorum) return 'needs-quorum';
  return live.for > live.against ? 'passing' : 'failing';
}
