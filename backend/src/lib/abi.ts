import { parseAbi } from 'viem';

// Minimal ABI for AttendanceRegistry, mirroring smart-contract/src/interfaces/IAttendanceRegistry.sol.
// Only what the backend calls. Sessions are created and signed off by officer wallets, never here.

/** `IAttendanceRegistry.Status`. Only `Open` accepts mints; `Voided` is a Confirmed session governance later stopped counting. */
export const SESSION_STATUS = { Open: 0, Pending: 1, Confirmed: 2, Rejected: 3, Voided: 4 } as const;

export const ATTENDANCE_ABI = [
  {
    type: 'function',
    name: 'mint',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'sessionId', type: 'uint256' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'getSession',
    inputs: [{ name: 'id', type: 'uint256' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'date', type: 'uint64' },
          { name: 'maxAttendees', type: 'uint16' },
          { name: 'minted', type: 'uint16' },
          { name: 'name', type: 'string' },
          { name: 'semester', type: 'string' },
          { name: 'metadataCid', type: 'string' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getSignOff',
    inputs: [{ name: 'id', type: 'uint256' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'closer', type: 'address' },
          { name: 'confirmedAt', type: 'uint48' },
          { name: 'count', type: 'uint16' },
          { name: 'status', type: 'uint8' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'balanceOf',
    inputs: [
      { name: 'account', type: 'address' },
      { name: 'id', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'hasRole',
    inputs: [
      { name: 'role', type: 'bytes32' },
      { name: 'account', type: 'address' },
    ],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getRoleMemberCount',
    inputs: [{ name: 'role', type: 'bytes32' }],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getRoleMember',
    inputs: [
      { name: 'role', type: 'bytes32' },
      { name: 'index', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'standingOf',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  { type: 'error', name: 'SessionDoesNotExist', inputs: [] },
  { type: 'error', name: 'SessionNotOpen', inputs: [] },
  { type: 'error', name: 'SessionFull', inputs: [] },
  { type: 'error', name: 'AlreadyCheckedIn', inputs: [] },
  { type: 'error', name: 'InvalidRecipient', inputs: [] },
  { type: 'error', name: 'MintingIsPaused', inputs: [{ name: 'pausedUntil', type: 'uint64' }] },
  { type: 'error', name: 'AccessControlUnauthorizedAccount', inputs: [{ name: 'account', type: 'address' }, { name: 'neededRole', type: 'bytes32' }] },
] as const;

/** The events that change what the backend shows about a session. */
export const SESSION_EVENTS = parseAbi([
  'event SessionCreated(uint256 indexed sessionId, uint64 date, string name, string semester, uint16 maxAttendees, address indexed createdBy)',
  'event SessionClosed(uint256 indexed sessionId, address indexed closer, uint16 count)',
  'event SessionConfirmed(uint256 indexed sessionId, address indexed confirmer, uint48 confirmedAt, uint16 count)',
  'event SessionRejected(uint256 indexed sessionId, address indexed rejecter)',
  'event SessionVoided(uint256 indexed sessionId, address indexed caller, uint48 voidedAt)',
]);
