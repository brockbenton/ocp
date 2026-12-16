import { parseAbi } from 'viem';

/**
 * The slice of AttendanceRegistry the app calls. Source of truth:
 * `smart-contract/src/interfaces/IAttendanceRegistry.sol`; keep the two in step.
 */
export const REGISTRY_ABI = parseAbi([
  'function createSession(uint256 id, uint64 date, string name, string semester, uint16 maxAttendees, string metadataCid)',
  'function closeSession(uint256 id)',
  'function confirmSession(uint256 id)',
  'function rejectSession(uint256 id)',
  'function pauseMinting()',
  'function unpauseMinting()',
  'function pausedUntil() view returns (uint64)',
  'function nextPauseAt(address officer) view returns (uint256)',
  'function unpauseApprover() view returns (address)',
  'error SessionAlreadyExists()',
  'error InvalidMaxAttendees()',
  'error InvalidDate()',
  'error SessionNotOpen()',
  'error SessionDoesNotExist()',
  'error NotPending()',
  'error SameOfficer()',
  'error NotOfficerOrTimelock(address caller)',
  'error MintingIsPaused(uint64 pausedUntil)',
  'error MintingNotPaused()',
  'error PauseCooldown(uint256 availableAt)',
  'error AlreadyApproved()',
]);

/** What a person should read when the chain rejects one of the officer calls. */
export const REGISTRY_ERROR_TEXT: Record<string, string> = {
  SessionAlreadyExists: 'A meeting with this id already exists. Try again.',
  InvalidMaxAttendees: 'Max attendees must be between 1 and 300.',
  InvalidDate: 'Pick a valid date.',
  SessionNotOpen: 'This meeting is no longer open.',
  SessionDoesNotExist: 'This meeting does not exist onchain.',
  NotPending: 'This meeting is not waiting for review.',
  SameOfficer: 'A different officer must confirm. You closed this meeting.',
  NotOfficerOrTimelock: 'Only officers can do this.',
  MintingIsPaused: 'Check-ins are paused.',
  MintingNotPaused: 'Check-ins are not paused.',
  PauseCooldown: 'You already paused check-ins in the last 30 days.',
  AlreadyApproved: 'You already approved resuming check-ins. A second officer must approve.',
};
