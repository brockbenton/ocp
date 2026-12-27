import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';

const OFFICER = '0x1111111111111111111111111111111111111111';
const TARGET = '0x4444444444444444444444444444444444444444';

const chain = vi.hoisted(() => ({
  officers: new Set<string>(),
  rpcDown: false,
  writes: [] as unknown[],
}));

// Every wallet client records its writes, so any on-chain role change would show up.
vi.mock('viem', async (importOriginal) => ({
  ...(await importOriginal<typeof import('viem')>()),
  createWalletClient: () => ({
    writeContract: async (call: unknown) => {
      chain.writes.push(call);
      return '0xtx';
    },
  }),
}));
vi.mock('@privy-io/server-auth', () => ({
  PrivyClient: class {
    async getUser() {
      return {
        id: 'did:privy:officer',
        linkedAccounts: [
          { type: 'smart_wallet', smartWalletType: 'coinbase_smart_wallet', address: '0x1111111111111111111111111111111111111111' },
        ],
      };
    }
  },
}));
vi.mock('../src/services/officers.service', () => ({
  listOfficers: async () => {
    if (chain.rpcDown) throw new Error('RPC unavailable');
    return [...chain.officers];
  },
}));
vi.mock('../src/services/onchain.service', () => ({
  hasAdminRoleOnChain: async (wallet: string) => {
    if (chain.rpcDown) throw new Error('RPC unavailable');
    return chain.officers.has(wallet.toLowerCase());
  },
  tokenBalanceOnChain: async () => 0n,
}));

// The retired key is deliberately configured, as it might still be on a deploy.
const LEGACY_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

let app: import('express').Express;

beforeAll(async () => {
  vi.stubEnv('DEFAULT_ADMIN_PRIVATE_KEY', LEGACY_KEY);
  app = (await import('../src/app')).createApp();
});

beforeEach(async () => {
  chain.officers = new Set([OFFICER]);
  chain.rpcDown = false;
  chain.writes = [];
});

const auth = { Authorization: 'Bearer test' };

describe('officers cannot change roles, even with the legacy key configured', () => {
  it('has no route to grant a role', async () => {
    const res = await request(app).post('/api/v1/admin/roles').set(auth).send({ walletAddress: TARGET });
    expect(res.status).toBe(404);
    expect(chain.writes).toEqual([]);
  });

  it('has no route to revoke a role', async () => {
    chain.officers.add(TARGET);

    const res = await request(app).delete(`/api/v1/admin/roles/${TARGET}`).set(auth);
    expect(res.status).toBe(404);
    expect(chain.writes).toEqual([]);
  });

  it('does not use the legacy key when publishing metadata', async () => {
    const res = await request(app).post('/api/v1/admin/ipfs/publish').set(auth);
    expect(res.status).toBe(200);
    expect(chain.writes).toEqual([]);
  });

  it('references the legacy key nowhere in the backend source', () => {
    const src = path.resolve(__dirname, '../src');
    const offenders = (readdirSync(src, { recursive: true }) as string[])
      .filter((file) => file.endsWith('.ts'))
      .filter((file) => /DEFAULT_ADMIN_PRIVATE_KEY|defaultAdmin/.test(readFileSync(path.join(src, file), 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('officers are read from the registry', () => {
  const list = () => request(app).get('/api/v1/admin/roles').set(auth);

  it('lists exactly the wallets the chain reports, with nothing stored or invented', async () => {
    chain.officers.add(TARGET);
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ walletAddress: OFFICER }, { walletAddress: TARGET }]);
  });

  it('drops a wallet the moment the chain stops reporting it', async () => {
    chain.officers.add(TARGET);
    expect((await list()).body.data).toHaveLength(2);
    chain.officers.delete(TARGET);
    expect((await list()).body.data).toEqual([{ walletAddress: OFFICER }]);
  });

  it('fails closed when the chain cannot be read', async () => {
    chain.rpcDown = true;
    const res = await list();
    expect(res.status).toBe(503);
  });
});
