import { parseAbi } from 'viem';

/** The officer calls on `AttendanceRegistry` (see `smart-contract/src/interfaces/IAttendanceRegistry.sol`). */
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
]);

/** `MAX_ATTENDEES` in the contract. */
export const MAX_ATTENDEES = 300;
export const DEFAULT_MAX_ATTENDEES = 150;

const FALL_START_MONTH = 7;

/** Aug 1 to Dec 31 is Fall, Jan 1 to Jul 31 is Spring: the rule the backend mirrors with. */
export function semesterFor(date: Date): string {
  const season = date.getUTCMonth() >= FALL_START_MONTH ? 'Fall' : 'Spring';
  return `${season} ${date.getUTCFullYear()}`;
}

/** Revert names the registry can return to an officer, in words an officer can act on. */
const REVERT_MESSAGES: Record<string, string> = {
  AccessControlUnauthorizedAccount: 'Your wallet is not an officer on this registry.',
  SessionAlreadyExists: 'A session with that id already exists. Try again.',
  SessionNotOpen: 'This session is not open.',
  SessionDoesNotExist: 'This session does not exist on the registry.',
  SameOfficer: 'A different officer than the one who closed it has to confirm.',
  NotPending: 'This session is not waiting for confirmation.',
  InvalidMaxAttendees: `Capacity must be between 1 and ${MAX_ATTENDEES}.`,
  InvalidDate: 'Pick a valid date.',
  MintingNotPaused: 'Check-ins are not paused.',
  PauseCooldown: 'You already paused check-ins in the last 30 days.',
  AlreadyApproved: 'You already approved resuming check-ins. A second officer must approve.',
};

export function registryErrorMessage(err: unknown): string {
  const text = err instanceof Error ? `${err.name} ${err.message} ${String((err as { cause?: unknown }).cause ?? '')}` : String(err);
  for (const [name, message] of Object.entries(REVERT_MESSAGES)) {
    if (text.includes(name)) return message;
  }
  if (/reject|denied|cancel/i.test(text)) return 'The request was cancelled.';
  return 'The transaction did not go through. Check the session and try again.';
}
