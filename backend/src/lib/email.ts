import { createHmac } from 'node:crypto';
import type { User } from '@privy-io/server-auth';

/** The only school whose accounts can earn Standing (#71 decision, 2026-12-10). */
export const SCHOOL_DOMAIN = 'colorado.edu';

/**
 * The inbox an address delivers to: trimmed, lowercase, and without a `+tag`, so
 * `A+club@Colorado.edu` and `a@colorado.edu` are one inbox. Null if it is not an address.
 */
export function normalizeEmail(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  const at = trimmed.lastIndexOf('@');
  if (at < 1 || at === trimmed.length - 1) return null;
  const local = trimmed.slice(0, at).split('+')[0];
  const domain = trimmed.slice(at + 1);
  if (!local || /\s|@/.test(local) || !/^[a-z0-9.-]+$/.test(domain)) return null;
  return `${local}@${domain}`;
}

/** `colorado.edu` itself or a subdomain of it; whole labels only, so lookalikes fail. */
export function isSchoolDomain(domain: string): boolean {
  return domain === SCHOOL_DOMAIN || domain.endsWith(`.${SCHOOL_DOMAIN}`);
}

/**
 * Keyed hash of a normalized email. The key lives only in the backend environment, so the
 * database alone cannot be used to find out whose inbox a hash is (#71, item 8).
 */
export function hashEmail(normalized: string): string {
  const secret = process.env.EMAIL_HASH_SECRET;
  if (!secret) throw new Error('EMAIL_HASH_SECRET is not set');
  return createHmac('sha256', secret).update(normalized).digest('hex');
}

/**
 * The hash of the user's verified school inbox, or null when they have none. Privy
 * verifies every linked email and Google address with a login code, which is the proof.
 * With several school inboxes the lowest hash wins, so the choice never depends on order.
 */
export function schoolEmailHash(user: Pick<User, 'linkedAccounts'>): string | null {
  const hashes = (user.linkedAccounts ?? []).flatMap((account) => {
    const raw =
      account.type === 'email' ? account.address : account.type === 'google_oauth' ? account.email : null;
    const normalized = raw ? normalizeEmail(raw) : null;
    return normalized && isSchoolDomain(normalized.split('@')[1]) ? [hashEmail(normalized)] : [];
  });
  return hashes.sort()[0] ?? null;
}
