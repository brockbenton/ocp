import { formatUnits, getAddress } from 'viem';
import { publicClient } from '../lib/contract';
import { ATTENDANCE_ABI } from '../lib/abi';

const contractAddress = process.env.CONTRACT_ADDRESS as `0x${string}`;

/** Standing is 18-decimal fixed point (10 per confirmed attendance, halved every 180 days). */
export const STANDING_DECIMALS = 18;

// Each read walks every confirmed session on-chain, so reads are cached briefly. Standing
// only moves when a session is confirmed or as it decays, so a short delay is harmless.
const CACHE_TTL_MS = 30_000;
const CACHE_MAX_ENTRIES = 2_000;
// Parallel eth_calls per batch: enough to be quick, few enough not to trip RPC limits.
const READ_CONCURRENCY = 8;

const cache = new Map<string, { expiresAt: number; value: Promise<bigint> }>();

/** Test hook: forget every cached read. */
export function clearStandingCache(): void {
  cache.clear();
}

/**
 * The registry's Standing for an account, read with eth_call. Failures are not cached and
 * are thrown, never turned into zero: a wrong zero would misrank a member.
 */
export function standingOf(address: string, now: number = Date.now()): Promise<bigint> {
  const key = address.toLowerCase();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.value;

  const value = publicClient.readContract({
    address: contractAddress,
    abi: ATTENDANCE_ABI,
    functionName: 'standingOf',
    args: [getAddress(address)],
  });
  if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  cache.set(key, { expiresAt: now + CACHE_TTL_MS, value });
  value.catch(() => {
    if (cache.get(key)?.value === value) cache.delete(key);
  });
  return value;
}

/** Standing for many accounts, a few reads at a time. Rejects if any read fails. */
export async function standingsOf(addresses: string[]): Promise<Map<string, bigint>> {
  const result = new Map<string, bigint>();
  for (let i = 0; i < addresses.length; i += READ_CONCURRENCY) {
    const batch = addresses.slice(i, i + READ_CONCURRENCY);
    const values = await Promise.all(batch.map((a) => standingOf(a)));
    batch.forEach((a, j) => result.set(a.toLowerCase(), values[j]));
  }
  return result;
}

/** Fixed-point Standing as a decimal string, e.g. `"19.5"`. */
export function formatStanding(value: bigint): string {
  return formatUnits(value, STANDING_DECIMALS);
}
