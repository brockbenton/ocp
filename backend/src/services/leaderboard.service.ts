import prisma from '../lib/prisma';
import { currentRegistry } from '../lib/session';
import { standingsOf, formatStanding } from './standing.service';

export interface LeaderboardEntry {
  rank: number;
  walletAddress: string;
  /** Raw 18-decimal fixed-point Standing, as a string. */
  standing: string;
  standingFormatted: string;
  /** Attendance tokens held on the current registry. */
  attendances: number;
  lastSeen: string | null;
}

/**
 * Members ranked by the registry's Standing. Only people holding a token on the current
 * registry are listed: everyone else has exactly zero Standing. Equal Standing shares a
 * rank. Throws if the chain cannot be read, rather than ranking on guesses.
 */
async function buildLeaderboard(): Promise<LeaderboardEntry[]> {
  const members = await prisma.member.findMany({
    where: {
      checkIns: { some: { mintStatus: 'CONFIRMED', session: { registryAddress: currentRegistry() } } },
    },
    select: {
      walletAddress: true,
      checkIns: {
        where: { mintStatus: 'CONFIRMED', session: { registryAddress: currentRegistry() } },
        select: { checkedInAt: true },
        orderBy: { checkedInAt: 'desc' },
      },
    },
  });

  const standings = await standingsOf(members.map((m) => m.walletAddress));

  const rows = members
    .map((m) => ({
      walletAddress: m.walletAddress,
      standing: standings.get(m.walletAddress.toLowerCase()) ?? 0n,
      attendances: m.checkIns.length,
      lastSeen: m.checkIns[0]?.checkedInAt.toISOString() ?? null,
    }))
    .sort((a, b) => (a.standing === b.standing ? 0 : a.standing > b.standing ? -1 : 1) || a.walletAddress.localeCompare(b.walletAddress));

  let rank = 0;
  return rows.map((row, i) => {
    if (i === 0 || row.standing !== rows[i - 1].standing) rank = i + 1;
    return {
      rank,
      walletAddress: row.walletAddress,
      standing: row.standing.toString(),
      standingFormatted: formatStanding(row.standing),
      attendances: row.attendances,
      lastSeen: row.lastSeen,
    };
  });
}

// The whole ranking is cached and shared by every request: one chain read per minute at
// most, however many people open the page. Standing only moves when a session is confirmed
// or as it decays, so a minute is harmless. If a refresh fails, the last good ranking is
// served for up to STALE_LIMIT_MS (it decays slowly), then the failure is surfaced.
const FRESH_MS = 60_000;
const STALE_LIMIT_MS = 10 * 60_000;

let cached: { at: number; rows: LeaderboardEntry[] } | null = null;
let inflight: Promise<LeaderboardEntry[]> | null = null;

/** Test hook: forget the cached ranking. */
export function clearLeaderboardCache(): void {
  cached = null;
  inflight = null;
}

export async function getLeaderboard(now: number = Date.now()): Promise<LeaderboardEntry[]> {
  if (cached && now - cached.at < FRESH_MS) return cached.rows;
  inflight ??= buildLeaderboard()
    .then((rows) => {
      cached = { at: Date.now(), rows };
      return rows;
    })
    .finally(() => {
      inflight = null;
    });
  try {
    return await inflight;
  } catch (err) {
    if (cached && now - cached.at < STALE_LIMIT_MS) return cached.rows;
    throw err;
  }
}
