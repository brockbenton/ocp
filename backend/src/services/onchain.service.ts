import { getAddress, zeroAddress } from 'viem';
import { publicClient } from '../lib/contract';
import { ATTENDANCE_ABI, SESSION_STATUS } from '../lib/abi';
import { ADMIN_ROLE } from '../lib/roles';

const contractAddress = process.env.CONTRACT_ADDRESS as `0x${string}`;

/** On-chain source of truth for officer authorization (AccessControl.hasRole). */
export async function hasAdminRoleOnChain(wallet: string): Promise<boolean> {
  return publicClient.readContract({
    address: contractAddress,
    abi: ATTENDANCE_ABI,
    functionName: 'hasRole',
    args: [ADMIN_ROLE, getAddress(wallet)],
  }) as Promise<boolean>;
}

/** ERC-1155 balance of a member for a session token — used to reconcile mints. */
export async function tokenBalanceOnChain(
  member: `0x${string}`,
  sessionIdOnchain: string,
): Promise<bigint> {
  return publicClient.readContract({
    address: contractAddress,
    abi: ATTENDANCE_ABI,
    functionName: 'balanceOf',
    args: [getAddress(member), BigInt(sessionIdOnchain)],
  }) as Promise<bigint>;
}

export interface OnchainSession {
  date: Date;
  name: string;
  semester: string;
  maxAttendees: number;
  minted: number;
  /** True only while the registry accepts mints for this session. */
  open: boolean;
  /** The officer sign-off state; only CONFIRMED sessions count toward Standing. */
  signOff: SignOffState;
  /** The officer who closed it, once someone has. */
  closer: string | null;
}

export type SignOffState = 'OPEN' | 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'VOIDED';
const SIGN_OFF_STATES: SignOffState[] = ['OPEN', 'PENDING', 'CONFIRMED', 'REJECTED', 'VOIDED'];

/** An unknown status is an error: guessing one could count or hide a session wrongly. */
function signOffState(status: number): SignOffState {
  const state = SIGN_OFF_STATES[status];
  if (!state) throw new Error(`Unknown sign-off status ${status} from the registry`);
  return state;
}

/** A session as the registry holds it, or null when it does not exist. */
export async function readSessionOnChain(sessionIdOnchain: string): Promise<OnchainSession | null> {
  const id = BigInt(sessionIdOnchain);
  const [session, signOff] = await Promise.all([
    publicClient.readContract({ address: contractAddress, abi: ATTENDANCE_ABI, functionName: 'getSession', args: [id] }),
    publicClient.readContract({ address: contractAddress, abi: ATTENDANCE_ABI, functionName: 'getSignOff', args: [id] }),
  ]);
  if (session.date === 0n) return null;
  return {
    date: new Date(Number(session.date) * 1000),
    name: session.name,
    semester: session.semester,
    maxAttendees: session.maxAttendees,
    minted: session.minted,
    open: signOff.status === SESSION_STATUS.Open,
    signOff: signOffState(signOff.status),
    closer: signOff.closer === zeroAddress ? null : signOff.closer.toLowerCase(),
  };
}
