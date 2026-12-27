import { decodeErrorResult } from 'viem';
import { parseAbi } from 'viem';
import { GOVERNOR_ABI } from '@/lib/governor';
import { formatStanding } from './format';

/** Errors that can surface when a passed proposal runs: the Timelock's own, and the registry's. */
const EXECUTION_ERRORS = parseAbi([
  'error TimelockUnexpectedOperationState(bytes32 operationId, bytes32 expectedStates)',
  'error OfficerFloor()',
  'error InvalidOfficer(address account)',
  'error AdminLocked()',
  'error AccessControlUnauthorizedAccount(address account, bytes32 neededRole)',
]);
const ERRORS_ABI = [...GOVERNOR_ABI, ...EXECUTION_ERRORS];

const USER_CANCELLED = /user rejected|rejected the request|user denied|denied transaction/i;

const MESSAGES: Record<string, string> = {
  GovernorAlreadyCastVote: 'You already voted on this proposal.',
  GovernorUnexpectedProposalState: 'This proposal is not in a state where that can happen. Reload the page.',
  GovernorRestrictedProposer: 'This proposal can only be created by the wallet named in it.',
  GovernorNonexistentProposal: 'This proposal does not exist.',
  GovernorInvalidProposalLength: 'The proposal is malformed.',
  TimelockUnexpectedOperationState: 'The Timelock is not ready for this yet. Wait for the countdown to finish.',
  InvalidOfficer: 'The registry will not make that address an officer. Create a new proposal with a different wallet.',
  AdminLocked: 'The registry refused to change that role.',
  OfficerFloor: 'This would leave fewer than two officers, so the registry refused it.',
  AccessControlUnauthorizedAccount: 'The proposal tried something its wallet is not allowed to do.',
};

/** A readable message for a failed governance call; never a hex dump. */
export function governanceErrorMessage(error: unknown): string {
  const text = error instanceof Error ? `${error.name} ${error.message} ${String((error as { cause?: unknown }).cause ?? '')}` : String(error);
  if (USER_CANCELLED.test(text)) return 'You cancelled the request.';

  for (const data of text.match(/0x[0-9a-fA-F]{8,}/g) ?? []) {
    try {
      const decoded = decodeErrorResult({ abi: ERRORS_ABI, data: data as `0x${string}` });
      if (decoded.errorName === 'GovernorInsufficientProposerVotes') {
        const [, votes, threshold] = decoded.args as readonly [string, bigint, bigint];
        return `You need ${formatStanding(threshold)} Standing to propose and have ${formatStanding(votes)}.`;
      }
      if (MESSAGES[decoded.errorName]) return MESSAGES[decoded.errorName];
    } catch {
      // Not one of the Governor's errors; keep looking.
    }
  }
  for (const [name, message] of Object.entries(MESSAGES)) {
    if (new RegExp(`\\b${name}\\b`).test(text)) return message;
  }
  return 'The transaction did not go through. Reload the page and try again.';
}
