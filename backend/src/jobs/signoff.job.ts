import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { currentRegistry, mirrorSession } from '../lib/session';

const SYNC_INTERVAL_MS = 60_000;

/**
 * Re-reads every session on the current registry that officers have not finished signing
 * off, so a confirmed or rejected session reaches the stats within a minute. CONFIRMED and
 * REJECTED are not polled. A Confirmed session can still be voided by governance; the
 * indexer picks that up from the SessionVoided event. Returns how many changed.
 */
export async function syncSignOffs(): Promise<number> {
  const open = await prisma.session.findMany({
    where: { registryAddress: currentRegistry(), signOffStatus: { in: ['OPEN', 'PENDING'] } },
    select: { sessionIdOnchain: true, signOffStatus: true },
  });
  let changed = 0;
  for (const row of open) {
    try {
      const mirrored = await mirrorSession(row.sessionIdOnchain);
      if (mirrored && mirrored.session.signOffStatus !== row.signOffStatus) changed++;
    } catch (err) {
      logger.warn({ msg: 'Sign-off sync failed', sessionIdOnchain: row.sessionIdOnchain, err: (err as Error).message });
    }
  }
  return changed;
}

export function startSignOffSync(): void {
  const tick = () =>
    syncSignOffs().catch((err: Error) => logger.error({ msg: 'Sign-off sync crashed', err: err.message }));
  void tick();
  setInterval(tick, SYNC_INTERVAL_MS).unref();
}
