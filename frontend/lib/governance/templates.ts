import { encodeFunctionData, isAddress, parseAbi } from 'viem';
import { ADMIN_ROLE, RELAY_ROLE, type ProposalAction } from './actions';

export type TemplateKind = 'swap-officer' | 'add-officer' | 'remove-officer' | 'rotate-relay' | 'void-meeting' | 'statement';

export interface TemplateField {
  name: string;
  label: string;
  type: 'address' | 'number';
}

export interface Template {
  title: string;
  summary: string;
  fields: TemplateField[];
  /** A caution shown with the form. */
  note?: string;
}

export const TEMPLATES: Record<TemplateKind, Template> = {
  'swap-officer': {
    title: 'Replace an officer',
    summary: 'Makes the new officer first, then removes the old one, so the club never drops below two officers.',
    fields: [
      { name: 'oldOfficer', label: 'Officer to remove', type: 'address' },
      { name: 'newOfficer', label: 'New officer', type: 'address' },
    ],
  },
  'add-officer': {
    title: 'Add an officer',
    summary: 'Gives another wallet the officer role.',
    fields: [{ name: 'newOfficer', label: 'New officer', type: 'address' }],
  },
  'remove-officer': {
    title: 'Remove an officer',
    summary: 'Takes the officer role from a wallet.',
    fields: [{ name: 'oldOfficer', label: 'Officer to remove', type: 'address' }],
    note: 'The registry always keeps at least two officers. If this would leave fewer, it fails when it runs. To swap someone out, use "Replace an officer".',
  },
  'rotate-relay': {
    title: 'Replace the relay',
    summary: 'Moves the check-in relay role to a new wallet: new first, then the old one is removed.',
    fields: [
      { name: 'oldRelay', label: 'Current relay wallet', type: 'address' },
      { name: 'newRelay', label: 'New relay wallet', type: 'address' },
    ],
  },
  'void-meeting': {
    title: 'Void a meeting',
    summary: 'Stops a confirmed meeting from counting toward Standing from then on. Votes already cast do not change.',
    fields: [{ name: 'meetingId', label: 'Meeting id', type: 'number' }],
  },
  statement: {
    title: 'Ask the club a question',
    summary: 'A vote on a statement, such as a budget or an event. Nothing changes onchain; the result is the record.',
    fields: [],
  },
};

const ROLE_ABI = parseAbi([
  'function grantRole(bytes32 role, address account)',
  'function revokeRole(bytes32 role, address account)',
  'function voidSession(uint256 id)',
]);

export interface Targets {
  registry: `0x${string}`;
  timelock?: `0x${string}`;
}

export type BuildResult = { actions: ProposalAction[] } | { error: string };

const NO_VALUE = BigInt(0);
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/**
 * Builds the calls for a template from the form's values. Order matters: a swap grants the
 * new holder before it revokes the old one, so the officer floor never dips.
 */
export function buildActions(kind: TemplateKind, values: Record<string, string>, targets: Targets): BuildResult {
  // The registry refuses these as role holders, so a proposal naming one would pass a vote and then fail to run.
  const cannotHold = [ZERO_ADDRESS, targets.registry.toLowerCase(), targets.timelock?.toLowerCase()];
  const address = (name: string, label: string, newHolder = false): `0x${string}` | string => {
    const value = (values[name] ?? '').trim();
    if (!isAddress(value, { strict: false })) return `${label} must be a wallet address (0x…).`;
    const lower = value.toLowerCase() as `0x${string}`;
    return newHolder && cannotHold.includes(lower) ? `${label} cannot be that address.` : lower;
  };
  const role = (fn: 'grantRole' | 'revokeRole', roleHash: `0x${string}`, account: `0x${string}`): ProposalAction => ({
    target: targets.registry,
    value: NO_VALUE,
    data: encodeFunctionData({ abi: ROLE_ABI, functionName: fn, args: [roleHash, account] }),
  });
  const isError = (v: string): boolean => !v.startsWith('0x') || v.length !== 42;

  switch (kind) {
    case 'swap-officer':
    case 'rotate-relay': {
      const [oldName, newName, roleHash, oldLabel, newLabel] =
        kind === 'swap-officer'
          ? (['oldOfficer', 'newOfficer', ADMIN_ROLE, 'The officer to remove', 'The new officer'] as const)
          : (['oldRelay', 'newRelay', RELAY_ROLE, 'The current relay', 'The new relay'] as const);
      const old = address(oldName, oldLabel);
      if (isError(old)) return { error: old };
      const next = address(newName, newLabel, true);
      if (isError(next)) return { error: next };
      if (old === next) return { error: 'The two wallets must be different.' };
      return { actions: [role('grantRole', roleHash, next as `0x${string}`), role('revokeRole', roleHash, old as `0x${string}`)] };
    }
    case 'add-officer': {
      const next = address('newOfficer', 'The new officer', true);
      return isError(next) ? { error: next } : { actions: [role('grantRole', ADMIN_ROLE, next as `0x${string}`)] };
    }
    case 'remove-officer': {
      const old = address('oldOfficer', 'The officer to remove');
      return isError(old) ? { error: old } : { actions: [role('revokeRole', ADMIN_ROLE, old as `0x${string}`)] };
    }
    case 'void-meeting': {
      const id = (values.meetingId ?? '').trim();
      if (!/^\d+$/.test(id)) return { error: 'The meeting id must be a number.' };
      return {
        actions: [
          {
            target: targets.registry,
            value: NO_VALUE,
            data: encodeFunctionData({ abi: ROLE_ABI, functionName: 'voidSession', args: [BigInt(id)] }),
          },
        ],
      };
    }
    case 'statement':
      if (!targets.timelock) return { error: 'The timelock address is not configured, so statement votes are unavailable.' };
      // An empty call to the timelock changes nothing when it runs.
      return { actions: [{ target: targets.timelock, value: NO_VALUE, data: '0x' }] };
  }
}
