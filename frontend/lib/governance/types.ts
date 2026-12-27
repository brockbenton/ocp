/** OpenZeppelin's `IGovernor.ProposalState`, in enum order. */
export const PROPOSAL_STATES = [
  'Pending',
  'Active',
  'Canceled',
  'Defeated',
  'Succeeded',
  'Queued',
  'Expired',
  'Executed',
] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];

/** A proposal as emitted by `ProposalCreated`. Times are unix seconds. */
export interface Proposal {
  id: bigint;
  proposer: `0x${string}`;
  targets: readonly `0x${string}`[];
  values: readonly bigint[];
  calldatas: readonly `0x${string}`[];
  voteStart: number;
  voteEnd: number;
  /** The exact description string; its hash is needed to queue and execute. */
  description: string;
  title: string;
  body: string;
  createdBlock: bigint;
}

/** Live numbers for one proposal, read from the Governor. Votes are in Standing's 18 decimals. */
export interface ProposalLive {
  state: ProposalState;
  against: bigint;
  for: bigint;
  abstain: bigint;
  /** Null until the snapshot has passed: quorum is measured on the Standing at that moment. */
  quorum: bigint | null;
  /** True when quorum should be known (the snapshot passed) but the read failed. */
  quorumUnavailable: boolean;
  /** Unix seconds the Timelock allows execution; 0 until queued. */
  eta: number;
  /** Chain time minus this device's clock, in seconds, so countdowns follow the Timelock and not the device. */
  clockSkew: number;
  /** Whether the connected wallet has voted; null with no wallet. */
  hasVoted: boolean | null;
  /** The connected wallet's weight at the snapshot; null with no wallet or before the snapshot. */
  myWeight: bigint | null;
}
