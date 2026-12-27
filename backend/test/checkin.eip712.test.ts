import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { privateKeyToAccount } from 'viem/accounts';
import { verifyTypedData } from 'viem';
// What the browser signs: accepting these signatures proves both sides agree.
import * as browser from '../../frontend/lib/typedData';
import * as server from '../src/lib/typedData';
import { hashEmail } from '../src/lib/email';

// Anvil account #3.
const member = privateKeyToAccount('0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6');
const MEMBER = member.address.toLowerCase();
const MEMBER_CHECKSUM = member.address;
const OTHER_ACCOUNT = privateKeyToAccount('0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a');
const REGISTRY = '0x0000000000000000000000000000000000000001';
const OTHER_REGISTRY = '0x0000000000000000000000000000000000000002';
const BASE_SEPOLIA = 84532;
const SESSION_ID = '9001';


const privy = vi.hoisted(() => ({
  email: 'student@colorado.edu' as string | null,
  id: 'did:privy:eip712',
  wallet: '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
}));

vi.mock('@privy-io/server-auth', () => ({
  PrivyClient: class {
    async getUser() {
      return {
        id: privy.id,
        linkedAccounts: [
          ...(privy.email ? [{ type: 'email', address: privy.email }] : []),
          { type: 'smart_wallet', smartWalletType: 'coinbase_smart_wallet', address: privy.wallet },
        ],
      };
    }
  },
}));

// The chain: the registry's view of the session and the verifier. Standalone viem verifies
// plain ECDSA only, standing in for the RPC-backed ERC-1271 / ERC-6492 path.
const registry = vi.hoisted(() => ({
  open: true as boolean,
  exists: true as boolean,
  rpcDown: false as boolean,
}));
vi.mock('../src/services/onchain.service', () => ({
  hasAdminRoleOnChain: async () => false,
  tokenBalanceOnChain: async () => 0n,
  readSessionOnChain: async () =>
    registry.exists
      ? { date: new Date('2026-11-20T18:00:00Z'), name: 'Binding', semester: 'Fall 2026', maxAttendees: 100, minted: 0, open: registry.open, signOff: registry.open ? 'OPEN' : 'PENDING' }
      : null,
}));

import { createApp } from '../src/app';
import { publicClient } from '../src/lib/contract';
import { generateQR } from '../src/services/qr.service';
import { adoptUnscopedSessions, sessionKey } from '../src/lib/session';
import prisma from '../src/lib/prisma';

const app = createApp();

const verifyCalls: { address: string }[] = [];
vi.spyOn(publicClient, 'verifyTypedData').mockImplementation(async (params) => {
  verifyCalls.push({ address: params.address });
  if (registry.rpcDown) throw new Error('RPC unavailable');
  return verifyTypedData(params as Parameters<typeof verifyTypedData>[0]);
});

async function sign(
  overrides: { chainId?: number; registry?: `0x${string}`; sessionId?: string; signer?: typeof member } = {},
  signedAt = Date.now(),
) {
  const request = browser.checkInTypedData(
    overrides.chainId ?? BASE_SEPOLIA,
    overrides.registry ?? REGISTRY,
    { sessionId: overrides.sessionId ?? SESSION_ID, member: MEMBER, signedAt },
  );
  // The wallet receives the request as JSON, so sign exactly what survives that trip.
  const memberSignature = await (overrides.signer ?? member).signTypedData(
    JSON.parse(JSON.stringify(request)) as Parameters<typeof member.signTypedData>[0],
  );
  return { memberSignature, signedAt };
}

/** A check-in signature made by another account for its own address. */
async function signAs(account: typeof member) {
  const signedAt = Date.now();
  const request = browser.checkInTypedData(BASE_SEPOLIA, REGISTRY, { sessionId: SESSION_ID, member: account.address, signedAt });
  const memberSignature = await account.signTypedData(
    JSON.parse(JSON.stringify(request)) as Parameters<typeof member.signTypedData>[0],
  );
  return { memberSignature, signedAt };
}

const checkIn = (body: object) =>
  request(app).post('/api/v1/check-in').set('Authorization', 'Bearer test').send(body);

/** A QR signed by the same key for a different chain or registry. */
async function qrFromDeployment(env: { CHAIN_ID?: string; CONTRACT_ADDRESS?: string }): Promise<string> {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.resetModules();
  const other = await import('../src/services/qr.service');
  const qr = await other.generateQR(SESSION_ID);
  vi.unstubAllEnvs();
  return qr;
}

// Only this file's session: other test files share the database.
const checkInCount = (mintStatus?: 'PENDING') =>
  prisma.checkIn.count({ where: { session: { sessionIdOnchain: SESSION_ID }, mintStatus } });

async function cleanUp() {
  await prisma.checkIn.deleteMany({ where: { session: { sessionIdOnchain: SESSION_ID } } });
  await prisma.session.deleteMany({ where: { sessionIdOnchain: SESSION_ID } });
  await prisma.member.deleteMany({ where: { walletAddress: { in: [MEMBER, OTHER_ACCOUNT.address.toLowerCase()] } } });
}

const newSession = (registryAddress: string) =>
  prisma.session.create({
    data: {
      registryAddress,
      sessionIdOnchain: SESSION_ID,
      name: 'Binding',
      date: new Date('2026-11-20T18:00:00Z'),
      semester: 'Fall 2026',
      createdBy: MEMBER,
      onchainStatus: 'CONFIRMED',
    },
  });

beforeAll(async () => {
  await cleanUp();
});
beforeEach(async () => {
  privy.email = 'student@colorado.edu';
  privy.id = 'did:privy:eip712';
  privy.wallet = '0x90F79bf6EB2c4f870365E785982E1f101E93b906';
  registry.open = true;
  registry.exists = true;
  registry.rpcDown = false;
  verifyCalls.length = 0;
  await cleanUp();
});
afterAll(cleanUp);

describe('check-in signatures are bound to chain and registry', () => {
  it('uses the same definitions in the browser and on the server', () => {
    expect(browser.CHECK_IN_TYPES).toEqual(server.CHECK_IN_TYPES);
    expect(browser.checkInDomain(1, REGISTRY)).toEqual(server.checkInDomain(1, REGISTRY));
  });

  it('accepts a signature made with the frontend definitions', async () => {
    const res = await checkIn({ qrPayload: await generateQR(SESSION_ID), ...(await sign()) });
    expect(res.status).toBe(202);
    expect(await checkInCount('PENDING')).toBe(1);
  });

  it.each([
    ['another chain', { CHAIN_ID: '8453' }],
    ['another registry', { CONTRACT_ADDRESS: OTHER_REGISTRY }],
  ])('rejects a QR issued for %s', async (_label, env) => {
    const res = await checkIn({ qrPayload: await qrFromDeployment(env), ...(await sign()) });
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({ code: 'INVALID_QR', message: 'Invalid QR signature' });
    expect(await checkInCount()).toBe(0);
  });

  it.each([
    ['another chain', { chainId: 8453 }],
    ['another registry', { registry: OTHER_REGISTRY as `0x${string}` }],
    ['another session', { sessionId: '9002' }],
    [
      'another wallet',
      { signer: privateKeyToAccount('0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a') },
    ],
  ])('rejects a member signature for %s', async (_label, overrides) => {
    const res = await checkIn({ qrPayload: await generateQR(SESSION_ID), ...(await sign(overrides)) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_SIGNATURE');
    expect(await checkInCount()).toBe(0);
  });

  it('verifies against the smart-wallet identity through the chain', async () => {
    await checkIn({ qrPayload: await generateQR(SESSION_ID), ...(await sign()) });
    expect(verifyCalls).toEqual([{ address: MEMBER_CHECKSUM }]);
  });

  it('fails closed with 503 when the signature cannot be verified', async () => {
    registry.rpcDown = true;
    const res = await checkIn({ qrPayload: await generateQR(SESSION_ID), ...(await sign()) });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CHAIN_UNAVAILABLE');
    expect(await checkInCount()).toBe(0);
  });

  it('rejects a session the registry no longer accepts mints for', async () => {
    registry.open = false;
    const res = await checkIn({ qrPayload: await generateQR(SESSION_ID), ...(await sign()) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SESSION_NOT_OPEN');
    expect(await checkInCount()).toBe(0);
  });

  it('rejects a session that does not exist on the registry', async () => {
    registry.exists = false;
    const res = await checkIn({ qrPayload: await generateQR(SESSION_ID), ...(await sign()) });
    expect(res.status).toBe(404);
  });

  it('rejects a plain-message signature of the old format', async () => {
    const signedAt = Date.now();
    const memberSignature = await member.signMessage({
      message: `I am checking into session ${SESSION_ID} as ${MEMBER} at ${signedAt}`,
    });
    const res = await checkIn({ qrPayload: await generateQR(SESSION_ID), memberSignature, signedAt });
    expect(res.status).toBe(400);
  });

  it.each(['abc', '-1', '1.5', String(2n ** 256n)])('rejects a QR whose session id is %s', async (sessionId) => {
    const payload = { sessionId, issuedAt: Date.now(), expiresAt: Date.now() + 1000, nonce: 'n' };
    const qrPayload = Buffer.from(JSON.stringify({ payload, signature: '0x00' })).toString('base64');
    const res = await checkIn({ qrPayload, ...(await sign()) });
    expect(res.body.error).toEqual({ code: 'INVALID_QR', message: 'Malformed QR payload' });
  });
});

describe('only verified school accounts earn', () => {
  const attempt = async () => checkIn({ qrPayload: await generateQR(SESSION_ID), ...(await sign()) });

  it.each([
    ['no email', null],
    ['a non-school email', 'student@gmail.com'],
    ['a lookalike domain', 'student@colorado.edu.evil.com'],
  ])('refuses an account with %s before touching the chain', async (_label, email) => {
    privy.email = email;
    const res = await attempt();
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(verifyCalls).toEqual([]);
    expect(await checkInCount()).toBe(0);
  });

  it('accepts a subdomain address and ties the account to the hashed inbox', async () => {
    privy.email = 'Student+club@cs.colorado.edu';
    expect((await attempt()).status).toBe(202);
    const stored = await prisma.member.findUniqueOrThrow({ where: { walletAddress: MEMBER } });
    expect(stored.emailHash).toBe(hashEmail('student@cs.colorado.edu'));
    expect(stored.verifiedAt).not.toBeNull();
    expect(JSON.stringify(stored)).not.toContain('student');
  });

  it('refuses a second account on the same inbox, plus-addresses included', async () => {
    expect((await attempt()).status).toBe(202);

    // Another account with its own wallet but the same inbox written differently.
    privy.wallet = OTHER_ACCOUNT.address;
    privy.id = 'did:privy:second';
    privy.email = 'STUDENT+again@colorado.edu';
    const res = await checkIn({ qrPayload: await generateQR(SESSION_ID), ...(await signAs(OTHER_ACCOUNT)) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_ALREADY_USED');
    expect(await checkInCount()).toBe(1);
  });

  it('keeps an account pinned to the inbox it claimed', async () => {
    expect((await attempt()).status).toBe(202);
    await prisma.checkIn.deleteMany({ where: { session: { sessionIdOnchain: SESSION_ID } } });
    privy.email = 'someone.else@colorado.edu';
    const res = await attempt();
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_CHANGED');
  });
});

describe('sessions are scoped to a registry', () => {
  it('mirrors the registry session without touching another registry\'s row', async () => {
    const other = await newSession(OTHER_REGISTRY);
    const res = await checkIn({ qrPayload: await generateQR(SESSION_ID), ...(await sign()) });
    expect(res.status).toBe(202);
    const mine = await prisma.session.findUniqueOrThrow({ where: sessionKey(SESSION_ID) });
    expect(mine).toMatchObject({ registryAddress: REGISTRY, name: 'Binding', createdBy: null });
    expect(mine.id).not.toBe(other.id);
  });

  it('allows the same on-chain id on two registries but not twice on one', async () => {
    await newSession(OTHER_REGISTRY);
    const here = await newSession(REGISTRY);
    await expect(newSession(REGISTRY)).rejects.toThrow(/Unique constraint/);
    expect(await prisma.session.findUnique({ where: sessionKey(SESSION_ID) })).toMatchObject({ id: here.id });
  });

  it('adopts rows recorded before sessions carried a registry', async () => {
    const legacy = await newSession('');
    expect(await adoptUnscopedSessions()).toBe(1);
    expect(await prisma.session.findUnique({ where: { id: legacy.id } })).toMatchObject({
      registryAddress: REGISTRY,
    });
    expect(await adoptUnscopedSessions()).toBe(0);
  });

  it('never looks a session up by on-chain id alone', () => {
    const src = path.resolve(__dirname, '../src');
    const offenders = (readdirSync(src, { recursive: true }) as string[])
      .filter((file) => file.endsWith('.ts'))
      .filter((file) => /where:\s*\{\s*sessionIdOnchain/.test(readFileSync(path.join(src, file), 'utf8')));
    expect(offenders).toEqual([]);
  });
});
