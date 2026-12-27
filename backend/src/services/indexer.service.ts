import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { publicClient } from '../lib/contract';
import { SESSION_EVENTS } from '../lib/abi';
import { currentRegistry, mirrorSession } from '../lib/session';

const contractAddress = process.env.CONTRACT_ADDRESS as `0x${string}`;

const POLL_MS = 15_000;
const START_CHUNK = BigInt(10_000);
const MIN_CHUNK = BigInt(250);
const ONE = BigInt(1);

/** Set after the first poll of this process, so a start block configured later is honoured once. */
let checkedStart = false;

/** For tests: forget that this process already checked the configured start block. */
export function resetStartCheck(): void {
  checkedStart = false;
}

/** First block to read when no cursor exists yet: the registry's deployment block. */
function startBlock(): bigint | null {
  const raw = process.env.REGISTRY_START_BLOCK;
  if (!raw) return null;
  if (!/^\d+$/.test(raw)) {
    logger.warn({ msg: 'REGISTRY_START_BLOCK is not a block number; ignoring it' });
    return null;
  }
  return BigInt(raw);
}

type SessionLog = { eventName: string; args: { sessionId?: bigint; createdBy?: string } };

/** Logs for one block range; narrows the range and retries when the node refuses it. */
async function readLogs(from: bigint, to: bigint, chunk: bigint): Promise<{ logs: SessionLog[]; to: bigint }> {
  try {
    const logs = await publicClient.getLogs({
      address: contractAddress,
      events: SESSION_EVENTS,
      fromBlock: from,
      toBlock: to,
    });
    return { logs: logs as unknown as SessionLog[], to };
  } catch (err) {
    const smaller = chunk / BigInt(2);
    if (smaller < MIN_CHUNK) throw err;
    return readLogs(from, from + smaller - ONE, smaller);
  }
}

/**
 * Reads new registry events and re-reads every session they touched from the chain, so the
 * chain, not any client, decides which sessions exist and what state they are in. The
 * session row is rewritten from `getSession` and `getSignOff`, so a replayed or reorged
 * event cannot leave a wrong state. Returns how many sessions were refreshed.
 */
export async function indexOnce(): Promise<number> {
  const registry = currentRegistry();
  const head = await publicClient.getBlockNumber();
  const cursor = await prisma.indexerCursor.findUnique({ where: { registryAddress: registry } });

  let next: bigint;
  if (cursor) {
    next = cursor.lastBlock + ONE;
    // A cursor made at the head (start block unset on first boot) would hide history for good.
    // When a deployment block is configured, read from it once per process: every session is
    // rewritten from the chain, so re-reading is safe.
    const start = checkedStart ? null : startBlock();
    checkedStart = true;
    if (start !== null && start < next) {
      logger.info({ msg: 'Re-reading registry history from REGISTRY_START_BLOCK', from: start.toString() });
      next = start;
    }
  } else {
    checkedStart = true;
    const start = startBlock();
    if (start === null) {
      // No deployment block configured: begin at the head. Earlier sessions are still
      // found when someone opens them or checks in, just not listed until then.
      logger.warn({ msg: 'REGISTRY_START_BLOCK is unset: indexing from the current block' });
      // Remember the head, or every poll would skip ahead again and read nothing.
      await prisma.indexerCursor.create({ data: { registryAddress: registry, lastBlock: head } });
      return 0;
    }
    next = start;
  }

  let refreshed = 0;
  while (next <= head) {
    const { logs, to } = await readLogs(next, next + START_CHUNK - ONE > head ? head : next + START_CHUNK - ONE, START_CHUNK);

    const creators = new Map<string, string | undefined>();
    for (const log of logs) {
      if (log.args.sessionId === undefined) continue;
      const id = log.args.sessionId.toString();
      if (log.eventName === 'SessionCreated') creators.set(id, log.args.createdBy);
      else if (!creators.has(id)) creators.set(id, undefined);
    }
    for (const [id, createdBy] of creators) {
      // One unreadable session must not stall every later one. It is refreshed again whenever
      // someone opens it, checks in, or the sign-off job runs.
      try {
        await mirrorSession(id, createdBy);
        refreshed++;
      } catch (err) {
        logger.error({ msg: 'Indexer could not refresh a session; skipping it', sessionId: id, err: (err as Error).message });
      }
    }

    // The cursor moves only after every session in the range is stored.
    await prisma.indexerCursor.upsert({
      where: { registryAddress: registry },
      update: { lastBlock: to },
      create: { registryAddress: registry, lastBlock: to },
    });
    next = to + ONE;
  }
  return refreshed;
}

export function startIndexer(): void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await indexOnce();
    } catch (err) {
      logger.error({ msg: 'Session indexer failed; will retry', err: (err as Error).message });
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(tick, POLL_MS).unref();
}
