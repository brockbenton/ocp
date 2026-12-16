import prisma from '../lib/prisma';
import { getPrivy } from '../middleware/auth';
import logger from '../lib/logger';
import { tokenMetadataUri, buildMeetingNumberMap } from './ipfs.service';
import { semesterArtUrl } from './art.service';
import { standingsOf, formatStanding } from './standing.service';
import { semesterFor, currentRegistry } from '../lib/session';

const CONFIRMED_STATUS = 'CONFIRMED' as const;

/**
 * Attendance numbers (percentages, streaks, headcounts) cover the current registry only,
 * and only sessions two officers have signed off, the same ones Standing counts. Open,
 * pending and rejected sessions are excluded. Sessions from an earlier registry stay as
 * read-only history in the vault and session list.
 */
const currentSessions = () =>
  ({ onchainStatus: CONFIRMED_STATUS, registryAddress: currentRegistry(), signOffStatus: 'CONFIRMED' }) as const;
const MS_PER_DAY = 86_400_000;
const ROLLING_WINDOW_DAYS = [30, 90, 180] as const;

/**
 * Attendance % denominator (resolved Open Question #3): ALL confirmed sessions
 * to date, so every member is measured against the same club-wide meeting count.
 * This matches the Phase 2 member table exactly — the vault and personal-stats
 * views reuse this definition so numbers never disagree across pages.
 */
function toPct(numerator: number, denominator: number): number {
  return denominator > 0 ? Math.round((numerator / denominator) * 100) : 0;
}

export interface MemberStat {
  id: string;
  walletAddress: string;
  linkedAccount: string | null;
  /** Registry Standing: raw 18-decimal fixed point, as a string. */
  standing: string;
  standingFormatted: string;
  tokensEarned: number;
  allTimeAttendancePct: number;
  currentSemesterAttendancePct: number;
  lastSeen: string | null;
  joinedAt: string;
  currentStreak: number;
  /** Attendance at each session in `recentSessions`, same order (oldest → newest). */
  recentAttendance: boolean[];
}

/** The trailing window of meetings the admin members table renders as a matrix. */
export const RECENT_SESSION_WINDOW = 6;

export interface RecentSession {
  sessionIdOnchain: string;
  name: string;
  date: string;
}

export async function buildMemberStats(
  includeLinkedAccount = true,
  now: number = Date.now(),
): Promise<{
  members: MemberStat[];
  totalSessions: number;
  currentSemester: string;
  recentSessions: RecentSession[];
}> {
  // 1. All confirmed sessions (needed for attendance % denominators)
  const sessions = await prisma.session.findMany({
    where: currentSessions(),
    select: { id: true, semester: true, sessionIdOnchain: true, name: true, date: true },
    orderBy: { date: 'desc' },
  });

  const totalSessions = sessions.length;
  const currentSemester = semesterFor(new Date(now));
  const confirmedSessionIds = new Set(sessions.map((s) => s.id));
  const currentSemesterSessionIds = new Set(
    sessions.filter((s) => s.semester === currentSemester).map((s) => s.id),
  );
  const currentSemesterTotal = currentSemesterSessionIds.size;

  // Trailing window for the members-table attendance matrix, oldest → newest so
  // the rendered columns read left-to-right in chronological order.
  const recentSessionsDesc = sessions.slice(0, RECENT_SESSION_WINDOW);
  const recentSessions: RecentSession[] = [...recentSessionsDesc].reverse().map((s) => ({
    sessionIdOnchain: s.sessionIdOnchain,
    name: s.name,
    date: s.date.toISOString(),
  }));

  // 2. All members with their check-ins (latest first for lastSeen)
  const members = await prisma.member.findMany({
    include: {
      checkIns: {
        select: { sessionId: true, checkedInAt: true, mintStatus: true },
        orderBy: { checkedInAt: 'desc' },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  // Resolve privyUserId → display name. Skipped for the public directory, which
  // strips linkedAccount (PII) anyway — avoids a needless Privy round-trip and
  // never fetches PII on the unauthenticated path.
  const privyDisplayMap = new Map<string, string | null>();
  if (includeLinkedAccount) {
    try {
      const privyUsers = await getPrivy().getUsers();
      for (const u of privyUsers) {
        const display =
          u.email?.address ??
          u.google?.email ??
          u.discord?.email ??
          u.discord?.username ??
          null;
        privyDisplayMap.set(u.id, display);
      }
    } catch (err) {
      logger.warn({ msg: 'Failed to fetch Privy users for member list', err: (err as Error).message });
    }
  }

  // Standing comes from the registry. Members with no confirmed token have none, so they
  // need no read; a failed read throws rather than showing a wrong zero.
  const holders = members
    .filter((m) => m.checkIns.some((c) => confirmedSessionIds.has(c.sessionId) && c.mintStatus === CONFIRMED_STATUS))
    .map((m) => m.walletAddress);
  const standings = await standingsOf(holders);

  // 4. Compute per-member stats
  const data: MemberStat[] = members.map((m) => {
    const standing = standings.get(m.walletAddress.toLowerCase()) ?? 0n;
    // A token is "earned" only once its mint CONFIRMS on-chain — PENDING/FAILED
    // must not be counted as a held token. Stats stay ≤ on-chain holdings.
    const earnedCheckIns = m.checkIns.filter(
      (c) => confirmedSessionIds.has(c.sessionId) && c.mintStatus === CONFIRMED_STATUS,
    );
    const tokensEarned = earnedCheckIns.length;

    const allTimeAttendancePct = toPct(tokensEarned, totalSessions);

    const semesterCheckIns = earnedCheckIns.filter((c) =>
      currentSemesterSessionIds.has(c.sessionId),
    ).length;
    const currentSemesterAttendancePct = toPct(semesterCheckIns, currentSemesterTotal);

    // Attendance history for this member, keyed by session row id. Reuses the
    // same confirmed-mint definition as tokensEarned so the matrix, the streak
    // and the token count can never disagree.
    const attendedSessionIds = new Set(earnedCheckIns.map((c) => c.sessionId));

    let currentStreak = 0;
    for (const s of sessions) {
      if (!attendedSessionIds.has(s.id)) break;
      currentStreak += 1;
    }

    const recentAttendance = [...recentSessionsDesc]
      .reverse()
      .map((s) => attendedSessionIds.has(s.id));

    return {
      id: m.id,
      walletAddress: m.walletAddress,
      linkedAccount: m.privyUserId != null ? (privyDisplayMap.get(m.privyUserId) ?? null) : null,
      standing: standing.toString(),
      standingFormatted: formatStanding(standing),
      tokensEarned,
      allTimeAttendancePct,
      currentSemesterAttendancePct,
      lastSeen: m.checkIns[0]?.checkedInAt.toISOString() ?? null,
      joinedAt: m.createdAt.toISOString(),
      currentStreak,
      recentAttendance,
    };
  });

  data.sort((a, b) => {
    const sa = BigInt(a.standing);
    const sb = BigInt(b.standing);
    return sa === sb ? b.tokensEarned - a.tokensEarned : sa > sb ? -1 : 1;
  });

  return { members: data, totalSessions, currentSemester, recentSessions };
}

// ── Phase 3: per-member vault & personal stats ──────────────────────────────
// Attendance is sourced from confirmed-session check-ins (there is no on-chain
// event indexer; check_ins is the recorded-attendance table).

export interface VaultToken {
  tokenId: string;
  sessionIdOnchain: string;
  /** The registry the token was minted on (lowercase). */
  registryAddress: string;
  /** True for tokens from an earlier registry: read-only history, no Standing. */
  legacy: boolean;
  name: string;
  date: string;
  semester: string;
  meetingNumber: number;
  mintStatus: 'PENDING' | 'CONFIRMED' | 'FAILED';
  txHash: string | null;
  imageUrl: string;
  metadataUri: string | null;
}

export interface MemberVault {
  walletAddress: string;
  found: boolean;
  tokenCount: number;
  tokens: VaultToken[];
}

export async function buildMemberVault(address: string): Promise<MemberVault> {
  const walletAddress = address.toLowerCase();
  const current = currentRegistry();

  // Every registry's sessions, so legacy tokens keep their history. Meeting numbers are
  // counted within one registry, and ids can repeat across registries.
  const confirmedSessions = await prisma.session.findMany({
    where: { onchainStatus: CONFIRMED_STATUS },
    select: { registryAddress: true, sessionIdOnchain: true, date: true, semester: true },
  });
  const meetingNumbers = new Map<string, Map<string, number>>();
  for (const registry of new Set(confirmedSessions.map((s) => s.registryAddress))) {
    meetingNumbers.set(registry, buildMeetingNumberMap(confirmedSessions.filter((s) => s.registryAddress === registry)));
  }

  const member = await prisma.member.findUnique({
    where: { walletAddress },
    include: {
      checkIns: {
        where: { session: { onchainStatus: CONFIRMED_STATUS } },
        include: { session: true },
        orderBy: { session: { date: 'desc' } },
      },
    },
  });

  if (!member) {
    return { walletAddress, found: false, tokenCount: 0, tokens: [] };
  }

  const tokens: VaultToken[] = member.checkIns.map((c) => {
    const legacy = c.session.registryAddress !== current;
    return {
      // Ids repeat across registries, so a legacy token's id carries its registry.
      tokenId: legacy ? `${c.session.registryAddress}:${c.session.sessionIdOnchain}` : c.session.sessionIdOnchain,
      sessionIdOnchain: c.session.sessionIdOnchain,
      registryAddress: c.session.registryAddress,
      legacy,
      name: c.session.name,
      date: c.session.date.toISOString(),
      semester: c.session.semester,
      meetingNumber: meetingNumbers.get(c.session.registryAddress)?.get(c.session.sessionIdOnchain) ?? 0,
      mintStatus: c.mintStatus,
      txHash: c.txHash,
      imageUrl: semesterArtUrl(c.session.semester),
      // The base CID belongs to the current registry's contract.
      metadataUri: legacy ? null : tokenMetadataUri(c.session.sessionIdOnchain),
    };
  });

  return { walletAddress, found: true, tokenCount: tokens.length, tokens };
}

export interface SemesterStat {
  semester: string;
  attended: number;
  total: number;
  pct: number;
}

export interface PersonalStats {
  walletAddress: string;
  found: boolean;
  tokensEarned: number;
  totalSessions: number;
  allTimeAttendancePct: number;
  currentSemester: string;
  currentSemesterTotal: number;
  currentSemesterAttendancePct: number;
  meetingsLast30Days: number;
  meetingsLast90Days: number;
  meetingsLast180Days: number;
  currentStreak: number;
  longestStreak: number;
  lastSeen: string | null;
  semesterBreakdown: SemesterStat[];
}

export async function buildPersonalStats(
  address: string,
  now: number = Date.now(),
): Promise<PersonalStats> {
  const walletAddress = address.toLowerCase();

  const confirmedSessions = await prisma.session.findMany({
    where: currentSessions(),
    select: { sessionIdOnchain: true, date: true, semester: true },
    orderBy: { date: 'desc' },
  });

  const totalSessions = confirmedSessions.length;
  const currentSemester = semesterFor(new Date(now));
  const currentSemesterTotal = confirmedSessions.filter(
    (s) => s.semester === currentSemester,
  ).length;

  // Session counts per semester, in recent-first order (confirmedSessions is desc).
  const semesterOrder: string[] = [];
  const totalsBySemester = new Map<string, number>();
  for (const s of confirmedSessions) {
    if (!totalsBySemester.has(s.semester)) semesterOrder.push(s.semester);
    totalsBySemester.set(s.semester, (totalsBySemester.get(s.semester) ?? 0) + 1);
  }

  const member = await prisma.member.findUnique({
    where: { walletAddress },
    include: {
      checkIns: {
        where: { session: currentSessions() },
        include: { session: { select: { sessionIdOnchain: true, date: true, semester: true } } },
        orderBy: { checkedInAt: 'desc' },
      },
    },
  });

  const base = {
    walletAddress,
    totalSessions,
    currentSemester,
    currentSemesterTotal,
  };

  if (!member) {
    return {
      ...base,
      found: false,
      tokensEarned: 0,
      allTimeAttendancePct: 0,
      currentSemesterAttendancePct: 0,
      meetingsLast30Days: 0,
      meetingsLast90Days: 0,
      meetingsLast180Days: 0,
      currentStreak: 0,
      longestStreak: 0,
      lastSeen: null,
      semesterBreakdown: semesterOrder.map((semester) => ({
        semester,
        attended: 0,
        total: totalsBySemester.get(semester) ?? 0,
        pct: 0,
      })),
    };
  }

  // Stats count only CONFIRMED mints (tokens actually held); PENDING/FAILED are
  // shown in the vault but excluded here so numbers never exceed on-chain holdings.
  const earnedCheckIns = member.checkIns.filter((c) => c.mintStatus === CONFIRMED_STATUS);
  const tokensEarned = earnedCheckIns.length;
  const allTimeAttendancePct = toPct(tokensEarned, totalSessions);
  const semesterAttended = earnedCheckIns.filter(
    (c) => c.session.semester === currentSemester,
  ).length;

  const [meetingsLast30Days, meetingsLast90Days, meetingsLast180Days] = ROLLING_WINDOW_DAYS.map(
    (days) =>
      earnedCheckIns.filter((c) => c.session.date.getTime() >= now - days * MS_PER_DAY).length,
  );

  const attendedIds = new Set(earnedCheckIns.map((c) => c.session.sessionIdOnchain));
  const currentStreak = computeCurrentStreak(confirmedSessions, attendedIds);
  const longestStreak = computeLongestStreak(confirmedSessions, attendedIds);

  const attendedBySemester = new Map<string, number>();
  for (const c of earnedCheckIns) {
    attendedBySemester.set(c.session.semester, (attendedBySemester.get(c.session.semester) ?? 0) + 1);
  }
  const semesterBreakdown = semesterOrder.map((semester) => {
    const attended = attendedBySemester.get(semester) ?? 0;
    const total = totalsBySemester.get(semester) ?? 0;
    return { semester, attended, total, pct: toPct(attended, total) };
  });

  return {
    ...base,
    found: true,
    tokensEarned,
    allTimeAttendancePct,
    currentSemesterAttendancePct: toPct(semesterAttended, currentSemesterTotal),
    meetingsLast30Days,
    meetingsLast90Days,
    meetingsLast180Days,
    currentStreak,
    longestStreak,
    lastSeen: member.checkIns[0]?.checkedInAt.toISOString() ?? null,
    semesterBreakdown,
  };
}

/** Consecutive most-recent meetings attended, counting back until the first miss. */
function computeCurrentStreak(
  sessionsDesc: { sessionIdOnchain: string }[],
  attendedIds: Set<string>,
): number {
  let streak = 0;
  for (const s of sessionsDesc) {
    if (!attendedIds.has(s.sessionIdOnchain)) break;
    streak += 1;
  }
  return streak;
}

function computeLongestStreak(
  sessionsDesc: { sessionIdOnchain: string }[],
  attendedIds: Set<string>,
): number {
  let longest = 0;
  let run = 0;
  for (const s of sessionsDesc) {
    if (attendedIds.has(s.sessionIdOnchain)) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  return longest;
}

// ── Phase 2: admin overview (attendance over time, headcount, WoW delta) ─────

export interface OverviewSessionPoint {
  sessionIdOnchain: string;
  name: string;
  date: string;
  semester: string;
  headcount: number;
  eligibleMembers: number;
  attendanceRate: number;
}

export interface AdminOverview {
  totalMembers: number;
  totalSessions: number;
  currentSemester: string;
  avgHeadcount: number;
  series: OverviewSessionPoint[];
  latest: { headcount: number; attendanceRate: number } | null;
  previous: { headcount: number; attendanceRate: number } | null;
  wow: { headcountDelta: number; attendanceRateDelta: number } | null;
}

export async function buildAdminOverview(now: number = Date.now()): Promise<AdminOverview> {
  const [sessions, members] = await Promise.all([
    prisma.session.findMany({
      where: currentSessions(),
      select: {
        sessionIdOnchain: true,
        name: true,
        date: true,
        semester: true,
        checkIns: { where: { mintStatus: CONFIRMED_STATUS }, select: { id: true } },
      },
      orderBy: { date: 'asc' },
    }),
    prisma.member.findMany({ select: { createdAt: true } }),
  ]);

  // A member is "eligible" for a session only if they had joined by its date, so
  // early sessions aren't diluted by members who joined later.
  const memberJoinTimes = members.map((m) => m.createdAt.getTime());

  const series: OverviewSessionPoint[] = sessions.map((s) => {
    const headcount = s.checkIns.length;
    const joinedByDate = memberJoinTimes.filter((t) => t <= s.date.getTime()).length;
    // Attendees are definitionally eligible — a first-time attendee whose join
    // timestamp lands after the scheduled date must not push the rate above 100%.
    const eligibleMembers = Math.max(headcount, joinedByDate);
    return {
      sessionIdOnchain: s.sessionIdOnchain,
      name: s.name,
      date: s.date.toISOString(),
      semester: s.semester,
      headcount,
      eligibleMembers,
      attendanceRate: toPct(headcount, eligibleMembers),
    };
  });

  const totalSessions = series.length;
  const currentSemester = semesterFor(new Date(now));
  const avgHeadcount =
    totalSessions > 0
      ? Math.round(series.reduce((sum, p) => sum + p.headcount, 0) / totalSessions)
      : 0;

  const latestPoint = series[totalSessions - 1] ?? null;
  const previousPoint = series[totalSessions - 2] ?? null;
  const latest = latestPoint
    ? { headcount: latestPoint.headcount, attendanceRate: latestPoint.attendanceRate }
    : null;
  const previous = previousPoint
    ? { headcount: previousPoint.headcount, attendanceRate: previousPoint.attendanceRate }
    : null;
  const wow =
    latest && previous
      ? {
          headcountDelta: latest.headcount - previous.headcount,
          attendanceRateDelta: latest.attendanceRate - previous.attendanceRate,
        }
      : null;

  return {
    totalMembers: members.length,
    totalSessions,
    currentSemester,
    avgHeadcount,
    series,
    latest,
    previous,
    wow,
  };
}
