# Backend — Rules & Conventions

## Club DAO

The backend targets the new `AttendanceRegistry` (`CONTRACT_ADDRESS`). Officers create, close and confirm sessions on-chain from their own wallets; the backend only reads sessions, signs QR codes and relays mints. The design is in `../README.md` and the contract rules in `../smart-contract/CLAUDE.md`. Voting power is called **Standing**.

## Stack
- **Node.js** + **Express** + **TypeScript** (strict)
- **PostgreSQL** + **Prisma ORM** — all DB access through Prisma client
- **Alchemy** — Base RPC endpoint, used through viem
- **viem** — contract interaction, signing, encoding (server-side)
- **Postgres-backed mint queue** — PENDING `check_ins` rows are minted by a single polling worker (run one backend instance)
- **zod** — request validation on all endpoints

## Project Structure
```
backend/
  src/
    routes/             # Express routers, one file per domain
      sessions.ts       # Session reads (from the registry) + QR generation
      check-in.ts       # Check-in verification + relay queue
      members.ts        # Member stats + token history
      admin.ts          # Admin dashboard endpoints
    services/
      qr.service.ts     # QR payload sign/verify logic
      relay.service.ts  # Transaction relay (mint via contract)
      stats.service.ts  # Attendance stat calculations
    jobs/
      mint.job.ts       # polling worker: mints PENDING check-ins from the check_ins table
    middleware/
      auth.ts           # Privy JWT verification
      admin.ts          # Admin role check (on-chain)
      validate.ts       # Zod request validation wrapper
    lib/
      prisma.ts         # Prisma client singleton
      contract.ts       # viem clients and accounts
      abi.ts            # Minimal contract ABI
    types/              # Shared TypeScript types
  prisma/
    schema.prisma
    migrations/
```

## API Conventions

### Routing
- All routes prefixed `/api/v1/`
- RESTful resource naming (nouns, not verbs)
- Admin routes under `/api/v1/admin/` — always require `adminMiddleware`

### Request / Response
- All request bodies validated with Zod schemas before handler logic
- Successful responses: `{ data: T }`
- Error responses: `{ error: { code: string, message: string } }`
- HTTP status codes used correctly: 200, 201, 400, 401, 403, 404, 409, 500
- Never leak stack traces or internal errors to clients

### Auth
- Member auth: Privy JWT in `Authorization: Bearer <token>` header, verified server-side
- Admin auth: Privy JWT + on-chain `ADMIN_ROLE` check; fails closed
- Every session, QR, export and PII route uses `adminMiddleware`, which reads the chain on
  each request (no role cache). `test/officer.access.test.ts` fails if a new session or
  admin route is not covered.
- `req.user` is typed as `{ privyUserId: string, walletAddress: string }`
- `walletAddress` is always the user's Coinbase **Smart Wallet** (`services/identity.service.ts`),
  which may not be deployed yet; never `user.wallet` or the embedded owner key

## QR Payload Spec
```ts
type QRPayload = {
  sessionId: string;   // on-chain session ID
  issuedAt: number;    // Unix timestamp ms
  expiresAt: number;   // Unix timestamp ms (issuedAt + QR_TTL_MS)
  nonce: string;       // random uuid, single-use
}
// Signed with QR_SIGNER_PRIVATE_KEY as EIP-712 `CheckInQR`
// Encoded as base64 JSON for QR code
```

## Check-in signatures
Both signatures are EIP-712 with domain `{name: 'OCP Check-In', version: '1', chainId,
verifyingContract: CONTRACT_ADDRESS}` (`src/lib/typedData.ts`, mirrored in
`frontend/lib/typedData.ts`). The member signs `CheckIn{sessionId, member, signedAt}`.
Verify with `publicClient.verifyTypedData` (ERC-1271 / ERC-6492), never ecrecover: the signer is
a smart wallet. An RPC failure is a `503`.

## School email gating
Only accounts with a Privy-verified `colorado.edu` email (or subdomain) can check in. `src/lib/email.ts`
normalizes (lowercase, `+tag` removed), matches whole domain labels and hashes with HMAC
(`EMAIL_HASH_SECRET`). `members.email_hash` is unique, so one inbox is one account. Never store or
log the raw email, and never expose the hash.

## Standing
Standing is read from the registry (`services/standing.service.ts`), never computed or stored in the
database. The public `GET /members` is the leaderboard, ranked by it. A failed read is a `503`.

## Session identity
A session is identified by `(registryAddress, sessionIdOnchain)`. Look sessions up only with
`sessionKey()` / `findSessionOr404()` from `src/lib/session.ts`, never by on-chain id alone.
Rows from an earlier registry are read-only history: attendance stats, the mint worker and IPFS metadata
filter to `currentRegistry()`; the vault and session list include them tagged `legacy`.

## Transaction Relay
- Relay wallet address holds `RELAY_ROLE` on the contract
- Mints are queued as PENDING rows in check_ins and sent by a polling worker — never blocking the HTTP response
- Job retries: max 3, exponential backoff
- Failed mints after retries: logged to DB with `status: 'failed'`, alertable
- Relay wallet balance monitored — alert if below threshold

## Conventions
- All DB queries through Prisma — no raw SQL unless performance-critical (document why)
- Wallet addresses stored lowercase, validated as checksummed on input
- All timestamps stored as UTC in DB
- Sensitive config (private keys, DB URL) via environment variables only — never committed
- BigInt from viem/contracts serialized as strings in JSON responses

## FORBIDDEN
- Raw `fetch` to RPC — use viem
- Directly calling contract from route handler — always go through relay queue
- Granting or revoking roles from the backend, or giving it a `DEFAULT_ADMIN_ROLE` key (#82)
- Storing private keys anywhere except environment variables
- `any` type
- `console.log` — use a structured logger (e.g. `pino`)
- Trusting member-supplied wallet addresses for minting without signature verification

## Environment Variables
Every variable read by `src/`, `scripts/` or `prisma/seed.ts` must be listed here and in
`.env.example` (a test enforces the latter).
```
# Required at startup
DATABASE_URL
ALCHEMY_API_KEY
CONTRACT_ADDRESS
RELAY_PRIVATE_KEY          # Wallet with RELAY_ROLE
QR_SIGNER_PRIVATE_KEY      # Signs QR payloads only; must hold no role on the registry
PRIVY_APP_ID
PRIVY_APP_SECRET
EMAIL_HASH_SECRET         # HMAC key for school-email hashes; never rotate after launch
CORS_ORIGINS               # Comma-separated frontend origins allowed by CORS

# Optional
CHAIN_ID                   # 8453 (Base Mainnet) or 84532 (Base Sepolia). Default: 84532
QR_TTL_MS                  # Default and maximum: 300000 (5 min)
PORT                       # Default: 3001
NODE_ENV                   # "production" switches to JSON logs at info level
PUBLIC_API_URL             # Base URL for art/badge links. Default: empty (relative URLs)
PINATA_JWT                 # Default: unset (metadata publish is a dry run)
CONTRACT_BASE_CID          # Default: unset (metadata URIs are null)
DEFAULT_SEMESTER_ART_CID   # Default: placeholder CID
SEMESTER_ART_CIDS          # JSON object {semester: cid}. Default: none
RELAY_MIN_BALANCE_ETH      # Default: 0.005
REGISTRY_START_BLOCK       # Registry deployment block, where the indexer starts. Default: current block
```

