import { decodeFunctionData, formatUnits, keccak256, parseAbi, toBytes } from 'viem';
import { shortenAddress } from '@/lib/address';
import { formatDuration } from './format';

export const ADMIN_ROLE = keccak256(toBytes('ADMIN_ROLE'));
export const RELAY_ROLE = keccak256(toBytes('RELAY_ROLE'));

const ROLE_NAMES: Record<string, string> = {
  [ADMIN_ROLE]: 'officer',
  [RELAY_ROLE]: 'relay',
};

/** Every call a proposal is expected to make; anything else is shown as unrecognized. */
const KNOWN_ABI = parseAbi([
  'function grantRole(bytes32 role, address account)',
  'function revokeRole(bytes32 role, address account)',
  'function voidSession(uint256 id)',
  'function setBaseCid(string baseCid)',
  'function setVotingDelay(uint48 newVotingDelay)',
  'function setVotingPeriod(uint32 newVotingPeriod)',
  'function setProposalThreshold(uint256 newProposalThreshold)',
  'function updateQuorumNumerator(uint256 newQuorumNumerator)',
  'function updateDelay(uint256 newDelay)',
]);

/** The addresses that give an action its meaning. */
export interface KnownContracts {
  registry?: string;
  governor?: string;
  timelock?: string;
}

export interface ProposalAction {
  target: `0x${string}`;
  value: bigint;
  data: `0x${string}`;
}

export interface ActionView {
  /** One plain sentence saying what executing this action does. */
  text: string;
  /** False for anything this app cannot read; the page warns people to read it with care. */
  recognized: boolean;
}

const same = (a: string, b?: string) => !!b && a.toLowerCase() === b.toLowerCase();

function whereLabel(target: string, known: KnownContracts): string | null {
  if (same(target, known.registry)) return 'the attendance registry';
  if (same(target, known.governor)) return 'the governor';
  if (same(target, known.timelock)) return 'the timelock';
  return null;
}

export function describeAction(action: ProposalAction, known: KnownContracts): ActionView {
  const where = whereLabel(action.target, known);
  const unrecognized = (): ActionView => ({
    text: `Call ${action.data === '0x' ? 'with no data' : `0x${action.data.slice(2, 10)}…`} on ${where ?? shortenAddress(action.target)}${action.value > BigInt(0) ? ` and send ${formatUnits(action.value, 18)} ETH` : ''}. This app cannot read this action. Read it with care.`,
    recognized: false,
  });

  if (action.value > BigInt(0)) return unrecognized();

  // Sent to the timelock with no data, it does nothing: a vote on a statement, no onchain effect.
  if (action.data === '0x' && same(action.target, known.timelock)) {
    return { text: 'No onchain change. This is a vote on the statement above.', recognized: true };
  }

  let decoded: ReturnType<typeof decodeFunctionData<typeof KNOWN_ABI>>;
  try {
    decoded = decodeFunctionData({ abi: KNOWN_ABI, data: action.data });
  } catch {
    return unrecognized();
  }
  const args = (decoded.args ?? []) as readonly unknown[];
  const registryOnly = same(action.target, known.registry);
  const governorOnly = same(action.target, known.governor);
  const timelockOnly = same(action.target, known.timelock);

  switch (decoded.functionName) {
    case 'grantRole':
    case 'revokeRole': {
      const role = ROLE_NAMES[String(args[0])];
      if (!registryOnly || !role) return unrecognized();
      const account = shortenAddress(String(args[1]));
      return {
        text:
          decoded.functionName === 'grantRole'
            ? `Make ${account} ${role === 'officer' ? 'an officer' : 'the relay'} of the registry.`
            : `Remove ${account} as ${role === 'officer' ? 'an officer' : 'the relay'} of the registry.`,
        recognized: true,
      };
    }
    case 'voidSession':
      return registryOnly
        ? { text: `Stop meeting ${String(args[0])} from counting toward Standing from now on. Votes already cast do not change.`, recognized: true }
        : unrecognized();
    case 'setBaseCid':
      return registryOnly ? { text: `Change where attendance token art is read from to "${String(args[0])}".`, recognized: true } : unrecognized();
    case 'setVotingDelay':
      return governorOnly ? { text: `Set the wait before voting opens to ${formatDuration(Number(args[0]))}.`, recognized: true } : unrecognized();
    case 'setVotingPeriod':
      return governorOnly ? { text: `Set how long voting stays open to ${formatDuration(Number(args[0]))}.`, recognized: true } : unrecognized();
    case 'setProposalThreshold':
      return governorOnly
        ? { text: `Set the Standing needed to create a proposal to ${Number(formatUnits(args[0] as bigint, 18))}.`, recognized: true }
        : unrecognized();
    case 'updateQuorumNumerator':
      return governorOnly ? { text: `Set the quorum to ${String(args[0])}% of all Standing.`, recognized: true } : unrecognized();
    case 'updateDelay':
      return timelockOnly ? { text: `Set the wait between a passed vote and execution to ${formatDuration(Number(args[0]))}.`, recognized: true } : unrecognized();
    default:
      return unrecognized();
  }
}
