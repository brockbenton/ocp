import { BaseError, ContractFunctionRevertedError, getAddress, parseEther } from 'viem';
import { mintOnChain, getRelayBalanceWei, relayAddress } from '../services/relay.service';
import { tokenBalanceOnChain } from '../services/onchain.service';
import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { currentRegistry } from '../lib/session';

export interface MintJobData {
  checkInId: string;
  memberAddress: `0x${string}`;
  sessionIdOnchain: string;
}

// The queue is the check_ins table: a PENDING row is a mint waiting to happen.
const POLL_INTERVAL_MS = 2000;
const MAX_ATTEMPTS = 3;
const BACKOFF_BASE_MS = 2000;
const BATCH_SIZE = 10;

// Below this the relay wallet likely can't pay gas, so mints will fail.
const RELAY_MIN_BALANCE_ETH = process.env.RELAY_MIN_BALANCE_ETH ?? '0.005';

export function isBalanceLow(balanceWei: bigint, minWei: bigint): boolean {
  return balanceWei < minWei;
}

/** Best-effort startup check so an unfunded relay wallet is obvious in the logs. */
async function logRelayBalance(): Promise<void> {
  try {
    const balanceWei = await getRelayBalanceWei();
    const balanceEth = Number(balanceWei) / 1e18;
    if (isBalanceLow(balanceWei, parseEther(RELAY_MIN_BALANCE_ETH))) {
      logger.warn({ msg: 'Relay wallet balance is low — mints may fail', relayAddress, balanceEth, minEth: RELAY_MIN_BALANCE_ETH });
    } else {
      logger.info({ msg: 'Relay wallet balance', relayAddress, balanceEth });
    }
  } catch (err) {
    logger.warn({ msg: 'Could not read relay wallet balance', err: (err as Error).message });
  }
}

/**
 * Idempotent mint. If the check-in is already CONFIRMED, or the token already
 * exists on-chain from a prior attempt whose DB write failed, we reconcile the
 * row instead of minting again (a re-mint would revert AlreadyCheckedIn).
 */
export async function runMintJob(data: MintJobData): Promise<void> {
  const { checkInId, memberAddress, sessionIdOnchain } = data;

  const existing = await prisma.checkIn.findUnique({
    where: { id: checkInId },
    select: { mintStatus: true },
  });
  if (existing?.mintStatus === 'CONFIRMED') {
    logger.info({ msg: 'Mint job skipped — already confirmed', checkInId });
    return;
  }

  if ((await tokenBalanceOnChain(memberAddress, sessionIdOnchain)) > 0n) {
    await prisma.checkIn.update({ where: { id: checkInId }, data: { mintStatus: 'CONFIRMED' } });
    logger.info({ msg: 'Mint job reconciled — token already minted on-chain', checkInId, memberAddress, sessionIdOnchain });
    return;
  }

  const txHash = await mintOnChain(memberAddress, sessionIdOnchain);
  await prisma.checkIn.update({ where: { id: checkInId }, data: { txHash, mintStatus: 'CONFIRMED' } });
  logger.info({ msg: 'Mint job completed', checkInId, txHash });
}

/**
 * Terminal-failure handler: only record FAILED if the token does not actually
 * exist on-chain — otherwise an earlier attempt succeeded and we mark CONFIRMED.
 */
export async function reconcileFailedMint(data: MintJobData): Promise<void> {
  const { checkInId, memberAddress, sessionIdOnchain } = data;

  let minted = false;
  try {
    minted = (await tokenBalanceOnChain(memberAddress, sessionIdOnchain)) > 0n;
  } catch (err) {
    logger.error({ msg: 'Balance check failed during mint reconciliation', checkInId, err: (err as Error).message });
  }

  const nextStatus = minted ? 'CONFIRMED' : 'FAILED';
  await prisma.checkIn
    .updateMany({ where: { id: checkInId, mintStatus: { not: 'CONFIRMED' } }, data: { mintStatus: nextStatus } })
    .catch((e: Error) => logger.error({ msg: 'Failed to update checkIn status', checkInId, err: e.message }));
}

/** Reverts that retrying cannot fix: the session closed, filled up or never existed. */
const PERMANENT_REVERTS = new Set(['SessionNotOpen', 'SessionDoesNotExist', 'SessionFull', 'InvalidRecipient', 'AlreadyCheckedIn']);
const PAUSE_RECHECK_MS = 60_000;

/** The registry's custom error name behind a failed mint, if the revert carried one. */
export function revertName(err: unknown): string | undefined {
  if (!(err instanceof BaseError)) return undefined;
  const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
  return revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
}

interface Retry {
  attempts: number;
  notBefore: number;
}

/** Wait before retry number `attempts` (2s, 4s, ...). */
export function backoffMs(attempts: number): number {
  return BACKOFF_BASE_MS * 2 ** (attempts - 1);
}

/**
 * Mints the oldest PENDING check-ins one at a time. One at a time prevents on-chain
 * nonce collisions; run a single backend instance. A failed mint waits out its backoff,
 * and after MAX_ATTEMPTS the row is reconciled to CONFIRMED or FAILED.
 */
export async function processPendingMints(retries: Map<string, Retry>): Promise<number> {
  const now = Date.now();
  const waiting = [...retries].filter(([, retry]) => retry.notBefore > now).map(([id]) => id);
  const pending = await prisma.checkIn.findMany({
    // Legacy-registry rows are read-only history: never mint them on the current registry.
    where: { mintStatus: 'PENDING', id: { notIn: waiting }, session: { registryAddress: currentRegistry() } },
    orderBy: { checkedInAt: 'asc' },
    take: BATCH_SIZE,
    select: {
      id: true,
      member: { select: { walletAddress: true } },
      session: { select: { sessionIdOnchain: true } },
    },
  });

  for (const row of pending) {
    const data: MintJobData = {
      checkInId: row.id,
      memberAddress: getAddress(row.member.walletAddress),
      sessionIdOnchain: row.session.sessionIdOnchain,
    };
    try {
      logger.info({ msg: 'Processing mint job', ...data });
      await runMintJob(data);
      retries.delete(row.id);
    } catch (err) {
      const reverted = revertName(err);
      if (reverted === 'MintingIsPaused') {
        // Officers paused minting. The check-in stays queued; it is not a failed attempt.
        logger.warn({ msg: 'Minting is paused, check-in stays pending', checkInId: row.id });
        retries.set(row.id, { attempts: retries.get(row.id)?.attempts ?? 0, notBefore: Date.now() + PAUSE_RECHECK_MS });
        continue;
      }
      if (reverted && PERMANENT_REVERTS.has(reverted)) {
        // AlreadyCheckedIn reconciles to CONFIRMED, the rest to FAILED; neither is retried.
        logger.warn({ msg: 'Mint rejected by the registry', checkInId: row.id, reason: reverted });
        retries.delete(row.id);
        await reconcileFailedMint(data);
        continue;
      }
      const attempts = (retries.get(row.id)?.attempts ?? 0) + 1;
      logger.error({ msg: 'Mint job failed', checkInId: row.id, attempts, err: (err as Error).message });
      if (attempts >= MAX_ATTEMPTS) {
        retries.delete(row.id);
        await reconcileFailedMint(data);
      } else {
        retries.set(row.id, { attempts, notBefore: Date.now() + backoffMs(attempts) });
      }
    }
  }
  return pending.length;
}

export function startMintWorker(): { stop: () => void } {
  const retries = new Map<string, Retry>();
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  const tick = async () => {
    try {
      await processPendingMints(retries);
    } catch (err) {
      logger.error({ msg: 'Mint worker poll failed', err: (err as Error).message });
    }
    if (!stopped) timer = setTimeout(tick, POLL_INTERVAL_MS);
  };

  logger.info({ msg: 'Mint worker started' });
  void logRelayBalance();
  void tick();
  return {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
