import { publicClient } from '@/lib/chain';
import { GOVERNANCE_READY, GOVERNOR_ADDRESS, GOVERNOR_START_BLOCK } from '@/lib/constants';
import { GOVERNOR_ABI } from '@/lib/governor';
import { scanInChunks } from './logs';
import { proposalStateName, splitDescription } from './proposals';
import type { Proposal, ProposalLive } from './types';

// Most providers cap one getLogs at about 10,000 blocks; a dedicated RPC can take more.
const LOG_CHUNK = BigInt(10_000);

interface CreatedLog {
  args: {
    proposalId?: bigint;
    proposer?: `0x${string}`;
    targets?: readonly `0x${string}`[];
    values?: readonly bigint[];
    calldatas?: readonly `0x${string}`[];
    voteStart?: bigint;
    voteEnd?: bigint;
    description?: string;
  };
  blockNumber: bigint;
}

/** A `ProposalCreated` log as a Proposal. */
export function toProposal(log: CreatedLog): Proposal {
  const { args } = log;
  const description = args.description ?? '';
  return {
    id: args.proposalId!,
    proposer: args.proposer!,
    targets: args.targets ?? [],
    values: args.values ?? [],
    calldatas: args.calldatas ?? [],
    voteStart: Number(args.voteStart),
    voteEnd: Number(args.voteEnd),
    description,
    ...splitDescription(description),
    createdBlock: log.blockNumber,
  };
}

/** Adds a proposal this session just created, so its page works before the next scan finds it. */
export function rememberProposal(proposal: Proposal): void {
  scanned ??= { through: GOVERNOR_START_BLOCK ?? BigInt(0), proposals: new Map() };
  scanned.proposals.set(proposal.id, proposal);
}

// Blocks this close to the head can still be reorganized away, so a scan leaves them for the next one.
const CONFIRMATIONS = BigInt(12);

// Proposals never change once created, so a scan only needs the blocks since the last one.
let scanned: { through: bigint; proposals: Map<bigint, Proposal> } | null = null;
let scanning: Promise<Proposal[]> | null = null;

/** Every proposal ever created, newest first, read from the Governor's logs. */
export function fetchProposals(): Promise<Proposal[]> {
  // One scan at a time: an overlapping call (a retry, a second tab of the same page) joins it.
  scanning ??= scan().finally(() => {
    scanning = null;
  });
  return scanning;
}

async function scan(): Promise<Proposal[]> {
  if (!GOVERNANCE_READY) return [];
  const head = await publicClient.getBlockNumber();
  const safe = head > CONFIRMATIONS ? head - CONFIRMATIONS : BigInt(0);
  const from = scanned ? scanned.through + BigInt(1) : GOVERNOR_START_BLOCK!;
  if (from <= safe) {
    const fresh = await scanInChunks(from, safe, LOG_CHUNK, (fromBlock, toBlock) =>
      publicClient.getContractEvents({
        address: GOVERNOR_ADDRESS,
        abi: GOVERNOR_ABI,
        eventName: 'ProposalCreated',
        fromBlock,
        toBlock,
      }),
    );
    const proposals = scanned?.proposals ?? new Map<bigint, Proposal>();
    for (const log of fresh) {
      const proposal = toProposal(log);
      proposals.set(proposal.id, proposal);
    }
    scanned = { through: safe, proposals };
  }
  return Array.from(scanned?.proposals.values() ?? []).sort((a, b) => b.voteStart - a.voteStart);
}

/** Current state, tally, quorum and the viewer's own standing for one proposal. */
export async function fetchProposalLive(proposal: Proposal, viewer: `0x${string}` | undefined): Promise<ProposalLive> {
  const governor = { address: GOVERNOR_ADDRESS!, abi: GOVERNOR_ABI } as const;
  const id = proposal.id;
  const snapshot = BigInt(proposal.voteStart);
  const [block, state, votes, eta] = await Promise.all([
    publicClient.getBlock(),
    publicClient.readContract({ ...governor, functionName: 'state', args: [id] }),
    publicClient.readContract({ ...governor, functionName: 'proposalVotes', args: [id] }),
    publicClient.readContract({ ...governor, functionName: 'proposalEta', args: [id] }),
  ]);
  // Both quorum and a member's weight are measured at the snapshot, which only exists once it has passed.
  const snapshotPassed = block.timestamp > snapshot;
  const [quorum, hasVoted, myWeight] = await Promise.all([
    snapshotPassed
      ? publicClient.readContract({ ...governor, functionName: 'quorum', args: [snapshot] }).catch(() => undefined)
      : null,
    viewer ? publicClient.readContract({ ...governor, functionName: 'hasVoted', args: [id, viewer] }) : null,
    viewer && snapshotPassed
      ? publicClient.readContract({ ...governor, functionName: 'getVotes', args: [viewer, snapshot] }).catch(() => null)
      : null,
  ]);
  return {
    state: proposalStateName(state),
    against: votes[0],
    for: votes[1],
    abstain: votes[2],
    quorum: quorum ?? null,
    // The snapshot has passed but the read failed (for example an RPC gas cap): say so, not "TBD".
    quorumUnavailable: quorum === undefined,
    eta: Number(eta),
    clockSkew: Number(block.timestamp) - Math.floor(Date.now() / 1000),
    hasVoted,
    myWeight,
  };
}
