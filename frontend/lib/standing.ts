/** The Standing rule, as the registry applies it. Shown to members; the contract decides the numbers. */
export const STANDING_PER_ATTENDANCE = 10;
export const STANDING_HALF_LIFE_DAYS = 180;

export const STANDING_RULE = `Each confirmed meeting earns ${STANDING_PER_ATTENDANCE} Standing. What you earned halves every ${STANDING_HALF_LIFE_DAYS} days, so Standing follows recent attendance. Your attendance record itself never decays.`;

/** "As of 3:42 PM" for a read made at `at` (ms since epoch), or null before the first read. */
export function formatAsOf(at: number, locale = 'en-US'): string | null {
  if (!at) return null;
  return new Date(at).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
