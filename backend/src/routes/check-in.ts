import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getAddress } from 'viem';
import { authMiddleware } from '../middleware/auth';
import { checkInLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { verifyQR } from '../services/qr.service';
import prisma from '../lib/prisma';
import logger from '../lib/logger';
import { mirrorSession } from '../lib/session';
import { chain, registryAddress, publicClient } from '../lib/contract';
import { CHECK_IN_TYPES, checkInDomain } from '../lib/typedData';
import { findOrCreateMember } from '../services/identity.service';

const router = Router();

// Maximum age of a member signature before the server rejects it.
const SIGNED_AT_MAX_AGE_MS = 60_000;

const checkInSchema = z.object({
  qrPayload: z.string().min(1),
  memberSignature: z.string().regex(/^0x[0-9a-fA-F]+$/, 'Invalid hex signature'),
  signedAt: z.number().int().positive(),
});

// POST /api/v1/check-in — member checks in to a session
router.post(
  '/',
  authMiddleware,
  checkInLimiter,
  validate(checkInSchema),
  async (req: Request, res: Response): Promise<void> => {
    const { qrPayload, memberSignature, signedAt } = req.body as z.infer<typeof checkInSchema>;
    const privyWalletAddress = req.user!.walletAddress;

    // 1. Reject stale signatures (older than 60s or more than 10s in the future)
    const now = Date.now();
    if (signedAt < now - SIGNED_AT_MAX_AGE_MS || signedAt > now + 10_000) {
      res.status(400).json({ error: { code: 'STALE_SIGNATURE', message: 'Signature timestamp is out of range' } });
      return;
    }

    // 1b. Only verified school accounts earn. Checked before any chain call.
    const emailHash = req.user!.schoolEmailHash;
    if (!emailHash) {
      res.status(403).json({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'Sign in with your colorado.edu email to check in' } });
      return;
    }

    // 2. Verify the QR payload (admin signature + expiry)
    let qr: Awaited<ReturnType<typeof verifyQR>>;
    try {
      qr = await verifyQR(qrPayload);
    } catch (err) {
      res.status(400).json({ error: { code: 'INVALID_QR', message: (err as Error).message } });
      return;
    }

    // 3. Verify the member's typed-data signature against their smart-wallet address. The
    //    wallet may be undeployed, so this goes through the chain (ERC-1271, and ERC-6492
    //    for wrapped signatures) rather than ecrecover. The domain binds it to this chain
    //    and registry, the struct to this session and this member.
    const checksummedAddress = getAddress(privyWalletAddress);
    let valid: boolean;
    try {
      valid = await publicClient.verifyTypedData({
        address: checksummedAddress,
        domain: checkInDomain(chain.id, registryAddress),
        types: CHECK_IN_TYPES,
        primaryType: 'CheckIn',
        message: {
          sessionId: BigInt(qr.sessionId),
          member: checksummedAddress,
          signedAt: BigInt(signedAt),
        },
        signature: memberSignature as `0x${string}`,
      });
    } catch (err) {
      // Could not reach the chain: fail closed, and say it is not the member's fault.
      logger.error({ msg: 'Signature verification unavailable', err: (err as Error).message });
      res.status(503).json({ error: { code: 'CHAIN_UNAVAILABLE', message: 'Could not verify the signature, try again' } });
      return;
    }

    // 4. A signature that does not validate for the authenticated wallet is rejected.
    if (!valid) {
      res.status(400).json({ error: { code: 'INVALID_SIGNATURE', message: 'Signature was not made by your wallet' } });
      return;
    }

    // 5. The registry decides whether the session exists and still takes check-ins.
    let found: Awaited<ReturnType<typeof mirrorSession>>;
    try {
      found = await mirrorSession(qr.sessionId);
    } catch (err) {
      logger.error({ msg: 'Registry read failed', sessionId: qr.sessionId, err: (err as Error).message });
      res.status(503).json({ error: { code: 'CHAIN_UNAVAILABLE', message: 'Could not read the registry' } });
      return;
    }
    if (!found) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found' } });
      return;
    }
    if (!found.onchain.open) {
      res.status(409).json({ error: { code: 'SESSION_NOT_OPEN', message: 'Session is not open for check-in' } });
      return;
    }
    const { session } = found;

    // 6. Find or create the member record
    let member = await findOrCreateMember(privyWalletAddress, req.user!.privyUserId);

    //    One account per inbox: the first account to check in claims the hash, and the
    //    account stays pinned to it. Another account on the same inbox is refused.
    if (member.emailHash && member.emailHash !== emailHash) {
      res.status(403).json({ error: { code: 'EMAIL_CHANGED', message: 'This account is tied to a different school email' } });
      return;
    }
    if (!member.emailHash) {
      try {
        member = await prisma.member.update({ where: { id: member.id }, data: { emailHash, verifiedAt: new Date() } });
      } catch (err: unknown) {
        if ((err as { code?: string }).code === 'P2002') {
          res.status(409).json({ error: { code: 'EMAIL_ALREADY_USED', message: 'Another account already uses this school email' } });
          return;
        }
        throw err;
      }
    }

    // 7. Create the check-in record.
    //    @@unique([memberId, sessionId]) prevents duplicate check-ins.
    //    nonce is stored for audit trail (not globally unique — multiple members share the same QR).
    let checkIn: { id: string };
    try {
      checkIn = await prisma.checkIn.create({
        data: {
          memberId: member.id,
          sessionId: session.id,
          nonce: qr.nonce,
          mintStatus: 'PENDING',
        },
      });
    } catch (err: unknown) {
      if ((err as { code?: string }).code === 'P2002') {
        res.status(409).json({ error: { code: 'ALREADY_CHECKED_IN', message: 'Already checked in to this session' } });
        return;
      }
      logger.error({ msg: 'Failed to create check-in record', err: (err as Error).message });
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to record check-in' } });
      return;
    }

    // 8. The PENDING row is the mint queue; the mint worker picks it up.
    logger.info({
      msg: 'Check-in recorded, mint pending',
      checkInId: checkIn.id,
      memberAddress: privyWalletAddress,
      sessionId: qr.sessionId,
    });

    res.status(202).json({
      data: {
        checkInId: checkIn.id,
        sessionId: qr.sessionId,
        memberAddress: checksummedAddress,
        status: 'PENDING',
      },
    });
  },
);

export default router;
