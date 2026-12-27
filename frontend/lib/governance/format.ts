import { formatUnits } from 'viem';

/** Standing is stored with 18 decimals; people read it as a plain number. */
export function formatStanding(wei: bigint): string {
  return Number(formatUnits(wei, 18)).toLocaleString('en-US', { maximumFractionDigits: 1 });
}

const UNITS: [string, number][] = [
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

/** "3 days", "1 hour", "45 seconds": a length of time, for settings and delays. */
export function formatDuration(seconds: number): string {
  for (const [name, size] of UNITS) {
    if (seconds >= size && seconds % size === 0) {
      const n = seconds / size;
      return `${n} ${name}${n === 1 ? '' : 's'}`;
    }
  }
  return `${seconds} second${seconds === 1 ? '' : 's'}`;
}

/** "2d 4h", "3h 12m", "45s": time left until a unix-seconds target; "now" once it has passed. */
export function countdown(targetSeconds: number, nowSeconds: number): string {
  let left = targetSeconds - nowSeconds;
  if (left <= 0) return 'now';
  const days = Math.floor(left / 86_400);
  left -= days * 86_400;
  const hours = Math.floor(left / 3_600);
  left -= hours * 3_600;
  const minutes = Math.floor(left / 60);
  const seconds = left - minutes * 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

const DATE_TIME: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };

export function formatTime(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString('en-US', DATE_TIME);
}
