import { Router, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { adminMiddleware } from '../middleware/admin';
import { generateQR } from '../services/qr.service';
import { currentRegistry, mirrorSession } from '../lib/session';
import prisma from '../lib/prisma';
import logger from '../lib/logger';

// Officers create, close and confirm sessions on-chain from their own wallets. The backend
// only reads them and signs QR codes for sessions the registry reports as open.
const router = Router();

const SESSION_ID = /^\d{1,78}$/;

/** Reads the session from the registry; sends the error response and returns null on failure. */
async function loadSession(sessionId: string, res: Response) {
  if (!SESSION_ID.test(sessionId)) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid session id' } });
    return null;
  }
  try {
    const found = await mirrorSession(sessionId);
    if (!found) res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found' } });
    return found;
  } catch (err) {
    logger.error({ msg: 'Registry read failed', sessionId, err: (err as Error).message });
    res.status(503).json({ error: { code: 'CHAIN_UNAVAILABLE', message: 'Could not read the registry' } });
    return null;
  }
}

const STATES = ['open', 'pending', 'confirmed', 'rejected', 'voided'] as const;
type SessionState = (typeof STATES)[number];

// GET /api/v1/sessions — every session on the current registry, as the indexer last read it.
// ?state=pending feeds the review queue. Officers only.
router.get('/', authMiddleware, adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const wanted = req.query.state;
  if (wanted !== undefined && !STATES.includes(wanted as SessionState)) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: `state must be one of ${STATES.join(', ')}` } });
    return;
  }
  // The registry has no voided state yet, so nothing can match it until the contract adds one.
  if (wanted === 'voided') {
    res.json({ data: [] });
    return;
  }
  const filter = wanted === undefined ? {} : { signOffStatus: (wanted as string).toUpperCase() as 'OPEN' | 'PENDING' | 'CONFIRMED' | 'REJECTED' };
  const rows = await prisma.session.findMany({
    where: { registryAddress: currentRegistry(), ...filter },
    include: { _count: { select: { checkIns: { where: { mintStatus: 'CONFIRMED' } } } } },
    orderBy: { date: 'desc' },
  });
  res.json({
    data: rows.map((s) => ({
      sessionId: s.sessionIdOnchain,
      registryAddress: s.registryAddress,
      name: s.name,
      date: s.date.toISOString(),
      semester: s.semester,
      state: s.signOffStatus.toLowerCase() as SessionState,
      createdBy: s.createdBy,
      closer: s.closer,
      maxAttendees: s.maxAttendees,
      minted: s.minted,
      attendeeCount: s._count.checkIns,
    })),
  });
});

// GET /api/v1/sessions/:sessionId — session details from the registry (officers only)
router.get(
  '/:sessionId',
  authMiddleware,
  adminMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    const found = await loadSession(req.params.sessionId, res);
    if (!found) return;
    const { session, onchain } = found;
    res.json({
      data: {
        id: session.id,
        sessionId: session.sessionIdOnchain,
        name: onchain.name,
        date: onchain.date.toISOString(),
        semester: onchain.semester,
        maxAttendees: onchain.maxAttendees,
        minted: onchain.minted,
        open: onchain.open,
      },
    });
  },
);

// GET /api/v1/sessions/:sessionId/qr — time-limited signed QR payload (officers only)
router.get(
  '/:sessionId/qr',
  authMiddleware,
  adminMiddleware,
  async (req: Request, res: Response): Promise<void> => {
    const found = await loadSession(req.params.sessionId, res);
    if (!found) return;

    if (!found.onchain.open) {
      res.status(409).json({ error: { code: 'SESSION_NOT_OPEN', message: 'Session is not open' } });
      return;
    }

    const qr = await generateQR(found.session.sessionIdOnchain);
    res.json({ data: { qr } });
  },
);

export default router;
