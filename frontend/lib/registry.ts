import { decodeErrorResult, parseAbi } from 'viem';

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
  'error AccessControlUnauthorizedAccount(address account, bytes32 neededRole)',
  'error SessionAlreadyExists()',
  'error SessionNotOpen()',
  'error SessionDoesNotExist()',
  'error SameOfficer()',
  'error NotPending()',
  'error InvalidMaxAttendees()',
  'error InvalidDate()',
  'error NotOfficerOrTimelock(address caller)',
  'error MintingIsPaused(uint64 pausedUntil)',
  'error MintingNotPaused()',
  'error PauseCooldown(uint256 availableAt)',
  'error AlreadyApproved()',
]);

/** `MAX_ATTENDEES` in the contract. */
export const MAX_ATTENDEES = 300;
export const DEFAULT_MAX_ATTENDEES = 150;

const FALL_START_MONTH = 7;

/** Semester of a picked calendar day ("2026-12-31"), with no timezone shift. */
export function semesterForDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return semesterFor(new Date(Date.UTC(year, month - 1, date)));
}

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

/** Thrown before closing when check-ins are still queued: a mint after close would revert. */
export class PendingMintsError extends Error {
  constructor(count: number) {
    super(`Check-ins are still being recorded onchain: ${count}. Try again in a minute.`);
    this.name = 'PendingMintsError';
  }
}

const USER_CANCELLED = /user rejected|rejected the request|user denied|denied transaction/i;

export function registryErrorMessage(err: unknown): string {
  if (err instanceof PendingMintsError) return err.message;
  const text = err instanceof Error ? `${err.name} ${err.message} ${String((err as { cause?: unknown }).cause ?? '')}` : String(err);
  if (USER_CANCELLED.test(text)) return 'The request was cancelled.';
  for (const [name, message] of Object.entries(REVERT_MESSAGES)) {
    if (text.includes(name)) return message;
  }
  // Bundler errors often carry only the raw revert data, so decode it with the ABI.
  for (const data of text.match(/0x[0-9a-fA-F]{8,}/g) ?? []) {
    try {
      const { errorName } = decodeErrorResult({ abi: REGISTRY_ABI, data: data as `0x${string}` });
      if (REVERT_MESSAGES[errorName]) return REVERT_MESSAGES[errorName];
    } catch {
      // Not one of the registry's errors; keep looking.
    }
  }
  return 'The transaction did not go through. Check the session and try again.';
}
