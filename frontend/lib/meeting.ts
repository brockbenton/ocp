import type { Meeting } from '@/lib/api/sessions';

export const MAX_ATTENDEES_LIMIT = 300;
export const DEFAULT_MAX_ATTENDEES = 50;
const RECENT_MEETINGS = 5;
const HEADROOM = 1.25;

/**
 * Prefills the attendee cap: the largest of the last few counted meetings plus 25%
 * headroom, so a good night is not cut off. Falls back to a default for a new club.
 */
export function suggestMaxAttendees(meetings: readonly Meeting[]): number {
  const recent = meetings
    .filter((m) => m.state === 'confirmed')
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, RECENT_MEETINGS);
  if (recent.length === 0) return DEFAULT_MAX_ATTENDEES;
  const peak = Math.max(...recent.map((m) => m.attendeeCount));
  return Math.min(MAX_ATTENDEES_LIMIT, Math.max(1, Math.ceil(peak * HEADROOM)));
}

/** "Fall 2026", "Spring 2027", "Summer 2026" for a local date. */
export function semesterOf(date: Date): string {
  const month = date.getMonth();
  const season = month <= 4 ? 'Spring' : month <= 6 ? 'Summer' : 'Fall';
  return `${season} ${date.getFullYear()}`;
}

/** Local day picked in the form, at the current time of day, as unix seconds. */
export function dayAtCurrentTime(day: string, now: Date = new Date()): Date {
  const [year, month, date] = day.split('-').map(Number);
  const at = new Date(now);
  at.setFullYear(year, month - 1, date);
  return at;
}

/** Meeting ids are unique by creation time, which the chain rejects if reused. */
export function newMeetingId(now: number = Date.now()): bigint {
  return BigInt(now);
}
