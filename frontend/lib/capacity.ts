import { MAX_ATTENDEES, DEFAULT_MAX_ATTENDEES } from '@/lib/registry';
import type { SessionWithCount } from '@/types';

const RECENT_MEETINGS = 5;
const HEADROOM = 1.25;

/**
 * Prefills a new meeting's capacity: the busiest of the last five confirmed meetings plus
 * 25% headroom, so a good night is not cut off. A new club gets the default.
 */
export function suggestCapacity(sessions: readonly SessionWithCount[]): number {
  const recent = sessions
    .filter((s) => !s.legacy && s.signOffStatus === 'CONFIRMED')
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, RECENT_MEETINGS);
  if (recent.length === 0) return DEFAULT_MAX_ATTENDEES;
  const peak = Math.max(...recent.map((s) => s.attendeeCount));
  return Math.min(MAX_ATTENDEES, Math.max(1, Math.ceil(peak * HEADROOM)));
}
