import { LeaderboardEntry, MemberVault, PersonalStats } from '@/types';
import { shortenAddress } from '@/lib/address';
import { apiRequest, ApiRequestError } from './client';

// Public reads by wallet address (no auth token required) — resolved Open Question #5.

const NOT_FOUND_STATUS = 404;

// A wallet with no on-chain / backend record isn't a failure — it's just an empty
// vault. Map a not-found response to `found: false` so brand-new members land on
// the empty state instead of a "couldn't load" connection error.
export async function getMemberVault(address: string): Promise<MemberVault> {
  try {
    return await apiRequest<MemberVault>(`/members/${encodeURIComponent(address)}/tokens`);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === NOT_FOUND_STATUS) {
      return { walletAddress: address, found: false, tokenCount: 0, tokens: [] };
    }
    throw error;
  }
}

export async function getPersonalStats(address: string): Promise<PersonalStats> {
  return apiRequest<PersonalStats>(`/members/${encodeURIComponent(address)}/stats`);
}

interface PublicMember {
  rank: number;
  walletAddress: string;
  standingFormatted: string;
  attendances: number;
}

// The server ranks by Standing. Equal Standing shares a rank.
export async function getLeaderboard(viewerAddress?: string): Promise<LeaderboardEntry[]> {
  const { members } = await apiRequest<{ members: PublicMember[] }>('/members');
  return members.map((member) => ({
    rank: member.rank,
    rankLabel: `#${String(member.rank).padStart(2, '0')}`,
    handle: shortenAddress(member.walletAddress),
    avatarSeed: member.walletAddress,
    standing: member.standingFormatted,
    tokens: member.attendances,
    isYou: member.walletAddress.toLowerCase() === viewerAddress?.toLowerCase(),
  }));
}

export interface MemberStanding {
  walletAddress: string;
  /** Raw 18-decimal fixed point. */
  standing: string;
  standingFormatted: string;
}

/** One account's Standing, read from the registry by the backend. */
export async function getMemberStanding(address: string): Promise<MemberStanding> {
  return apiRequest<MemberStanding>(`/members/${encodeURIComponent(address)}/standing`);
}
