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
// Accounts per Multicall3 request. A read costs roughly (confirmed sessions x ~10k gas), so
// 25 accounts stay far under an RPC's eth_call gas cap for hundreds of sessions.
const MULTICALL_CHUNK = 25;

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

/**
 * Standing for many accounts. Uncached accounts are read through Multicall3, a chunk per
 * RPC request instead of one request each. Every read still walks all confirmed sessions
 * on-chain, so chunks stay small enough to sit well inside the node's eth_call gas cap.
 * Rejects if any read fails.
 */
export async function standingsOf(addresses: string[], now: number = Date.now()): Promise<Map<string, bigint>> {
  const result = new Map<string, bigint>();
  const missing: string[] = [];
  for (const address of addresses) {
    const hit = cache.get(address.toLowerCase());
    if (hit && hit.expiresAt > now) result.set(address.toLowerCase(), await hit.value);
    else missing.push(address);
  }

  for (let i = 0; i < missing.length; i += MULTICALL_CHUNK) {
    const chunk = missing.slice(i, i + MULTICALL_CHUNK);
    const values = await publicClient.multicall({
      allowFailure: false,
      contracts: chunk.map((a) => ({
        address: contractAddress,
        abi: ATTENDANCE_ABI,
        functionName: 'standingOf' as const,
        args: [getAddress(a)] as const,
      })),
    });
    chunk.forEach((a, j) => {
      const key = a.toLowerCase();
      result.set(key, values[j]);
      if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
      cache.set(key, { expiresAt: now + CACHE_TTL_MS, value: Promise.resolve(values[j]) });
    });
  }
  return result;
}

/** Fixed-point Standing as a decimal string, e.g. `"19.5"`. */
export function formatStanding(value: bigint): string {
  return formatUnits(value, STANDING_DECIMALS);
}
