# Security — Onchain Club Protocol (OCP)

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's **Security → Report a vulnerability** (private advisory) on this repo.

## Review guidelines (for human and AI reviewers)

Check each PR against the inventory below and flag:

1. **Weakened protections:** any ✅ item made weaker, or a 🔧 item implemented differently from what is described here without updating this file.
2. **Keys and roles:** new private keys, new on-chain roles, or wider powers for an existing key. Update §2 with what the key can do if leaked.
3. **Standing / voting power:** any path that makes a token count without two distinct officers, any transfer or delegation, any change to the 10-per-attendance or half-life rules, or anything that lets past snapshots change.
4. **Signatures:** signed messages without `chainId` + contract binding, a nonce or an expiry; replay across sessions, contracts or chains.
5. **AuthZ:** officer checks that are not read live from the chain, that fail open on RPC errors, or that trust client-supplied addresses.
6. **Privacy:** PII (email, linked accounts) on any unauthenticated endpoint.
7. **Contracts:** violations of `smart-contract/CLAUDE.md` (proxies, `tx.origin`, `block.timestamp` in access control, unbounded governance parameters, transferable tokens).
8. **This file:** a PR that changes security behavior must update the matching row.

| Tag | Meaning |
|---|---|
| ✅ **Live** | Running today (the legacy attendance app) |
| 🔧 **Built** | Implemented and tested in `smart-contract/`; **not deployed or audited** |
| 🟡 **Planned** | Not built yet |
| ⚠️ **Gap** | Known weakness, not yet fixed |
| 📝 **Accepted** | Residual risk we have knowingly accepted |

---

## 1. Trust model

| Actor | Can | Cannot |
|---|---|---|
| **Members** | Check in, hold tokens, vote with their own Standing | Transfer tokens, delegate, vote with someone else's Standing |
| **Officers** (`ADMIN_ROLE`, at least 2) | Run meetings; one closes a session and a different one confirms it; reject Pending sessions; set metadata; pause minting | Change roles or parameters, confirm their own closing, create Standing alone |
| **Backend + relay** | Verify check-ins, pay gas, mint attendance tokens | Create Standing, forge votes, change roles or parameters |
| **Governance** (Governor + Timelock) | Roles, parameters, officer elections | Change its own Timelock; set parameters outside the on-chain bounds |

> 📝 **Core accepted risk:** whether someone was physically in the room is decided off-chain (QR + backend + officers). The contracts enforce per-session counts and two-officer confirmation; they cannot prove presence.

> ⚠️ **Mitigated, not closed (#113):** officers still confirm the attendance that elects officers. Two colluding officers can confirm fabricated sessions, but at most one session per 12 hours earns Standing (at most 300 attendees × 10 per window), and governance can void a confirmed session going forward (`voidSession`, Timelock only; officers cannot). Residual risk: colluding officers can still mint one session's worth of Standing every 12 hours, and a void takes a full proposal (about four days) and does not reach back into votes already cast. `.edu` gating with one account per email (#71) makes fabricated attendees need real school inboxes. A faculty-advisor co-signer was considered and not adopted.

## 2. Keys and roles

### Backend keys (new registry; the legacy contract is no longer used)

| Key (backend env) | On-chain role | Used for | If leaked |
|---|---|---|---|
| `RELAY_PRIVATE_KEY` | `RELAY_ROLE` | `mint` from the check-in queue | Mint attendance tokens into any open session ⚠️ |
| `QR_SIGNER_PRIVATE_KEY` | none | Signing QR payloads only | Forge QR codes (check-ins still need a member signature, an open session and the relay). Cannot create sessions or touch the registry |

- ✅ Keys live only in backend env vars, never in the frontend.
- ✅ The backend does not read `DEFAULT_ADMIN_PRIVATE_KEY` and has no role-change route (#82, #55).
- ⚠️ Delete `DEFAULT_ADMIN_PRIVATE_KEY` from every environment where it is set, and record which wallet holds `DEFAULT_ADMIN_ROLE` on the legacy contract. Removing the code does not revoke that role.

### New contracts

| Holder | Role | Notes |
|---|---|---|
| Timelock | `DEFAULT_ADMIN_ROLE` on the registry | 🔧 Cannot be revoked, renounced or granted to anyone else |
| Officers (min 2) | `ADMIN_ROLE` | 🔧 Send their own transactions from their own wallets; floor of 2 enforced on revoke and renounce |
| Relay | `RELAY_ROLE` | 🔧 Mints attendance tokens only. Cannot create Standing: a token counts only after two officers confirm its session |
| QR signer | none | ✅ `QR_SIGNER_PRIVATE_KEY`, new key per environment; the backend never signs a registry transaction with it |
| Guardian Safe | Timelock `CANCELLER` only | 🔧 Veto during bootstrap; anyone can expire it after 120 days |
| Deployer | temporary Timelock admin | 🔧 Renounces before `DeployClub` returns; the script reverts unless it holds no role |

## 3. Identity and authentication

| Feature | Status | Details |
|---|---|---|
| Email / Google / passkey login with an embedded wallet | ✅ | Privy |
| Server-side token verification | ✅ | `authMiddleware` verifies the Privy token on every authed request |
| Requests without a smart wallet rejected | ✅ | `403 NO_WALLET` |
| Identity pinned to the smart wallet | ✅ | The Coinbase Smart Wallet address, pinned per account on first sign-in. The embedded owner key and linked external wallets are never identities (#74) |
| Never enable Privy delegated actions / session signers | 🟡 | Hard rule, otherwise the backend could sign votes for members (#70) |
| Readable signing prompts | 🟡 | Typed EIP-712 with human-readable fields; Privy confirmation UI stays on (#70) |
| Only verified school accounts earn | ✅ | Check-in needs a Privy-verified `colorado.edu` email (exact domain or a subdomain; lookalikes such as `colorado.edu.evil.com` fail). Anyone can browse. Enforced in the backend only; no email data goes on-chain (#71) |
| One account per inbox | ✅ | The normalized email (lowercase, `+tag` removed) is hashed with HMAC-SHA256 keyed by `EMAIL_HASH_SECRET`; `members.email_hash` is unique and an account stays pinned to the hash it claimed. A second account on the same inbox gets `409`. This proves control of an inbox, not that someone is one person: it is not full Sybil resistance |
| Email hash secret | ✅ | `EMAIL_HASH_SECRET` lives only in backend env. If it leaks, hashes can be tested against guessed student emails. If it changes, every hash stops matching, so never rotate it after launch |
| Graduates and lost inboxes | 📝 | Not handled: losing the school inbox means losing the account. Standing decays anyway (#71) |

## 4. Check-in anti-cheat

| Feature | Status | Details |
|---|---|---|
| Signed QR payload | ✅ | EIP-712 `CheckInQR{sessionId, issuedAt, expiresAt, nonce}`, verified server-side |
| QR expiry | ✅ | 5 minutes (`QR_TTL_MS`, which can only shorten it); the projector page refreshes before expiry |
| Member signature bound to their wallet | ✅ | EIP-712 `CheckIn{sessionId, member, signedAt}`, checked with `publicClient.verifyTypedData` against the authenticated smart-wallet address (ERC-1271, and ERC-6492 so an undeployed wallet works). If the chain cannot be reached the check-in fails with `503`, never open |
| Stale-signature window | ✅ | At most 60 s old and 10 s in the future |
| One check-in per member per session | ✅ | DB unique constraint and the contract's `AlreadyCheckedIn` |
| Bound to chain and contract | ✅ | Domain `{name: "OCP Check-In", version: "1", chainId, verifyingContract: registry}`; no replay across chains or registries (#56) |
| Per-user rate limit | ✅ | 30 attempts per minute keyed by Privy user, not IP |
| Officer-set attendee cap | 🔧 | `maxAttendees` (1–300) per session, enforced on-chain |
| Open-session warning | 🟡 | Alert for sessions open longer than 6 hours. A nudge only; sessions never auto-close |

> ⚠️ A photo of the QR shared in a group chat works remotely for up to 5 minutes. Mitigations: the attendee cap, and two officers reviewing a session before it counts.

## 5. Standing (voting power)

| Feature | Status | Details |
|---|---|---|
| Soulbound | 🔧 | Transfers and approvals revert; `delegates(a) == a`; `delegate` / `delegateBySig` revert |
| Two distinct officers per session | 🔧 | One closes, a different officer (or the Timelock) confirms. Pending sessions count for nothing and never expire. Any officer can reject while Pending |
| Relay cannot create Standing | 🔧 | Minting an attendance token adds no voting power until the session is confirmed |
| Fixed rule | 🔧 | 10 per counted attendance, halved every half-life (180 days, immutable, 30–3650 days) |
| One earning session per 12 hours | 🔧 | A session confirmed less than 12 hours after the last counted one is still Confirmed but counts for nothing (`SessionNotCounted`). Empty and rejected sessions do not use the window, and a later void does not free it. Total Standing still equals the sum of member Standing |
| Stable past values | 🔧 | A session's tokens cannot change after it closes and it counts only from its confirmation time, so past snapshots recompute exactly |
| Bounded gas | 🔧 | Reads walk confirmed sessions (about 10k gas each); about 4M gas at 400 sessions. Check against paymaster gas caps |
| Legacy history is read-only | ✅ | Sessions and check-ins from an earlier registry stay in Postgres tagged by `registryAddress`. They are not counted in attendance numbers, are never minted on the current registry (the mint worker filters by it), and carry no Standing |
| Attendance stats follow officer sign-off | ✅ | Sessions mirror the registry's sign-off status (`sessions.sign_off_status`, refreshed every 60 s while OPEN or PENDING). Admin and member attendance numbers count only CONFIRMED sessions on the current registry, the same ones Standing counts. A confirmed session nobody checked in to is not in the database, so it is not in the denominator |
| Sessions come from the chain, not from clients | ✅ | An indexer reads `SessionCreated`, `SessionClosed`, `SessionConfirmed` and `SessionRejected` / `SessionVoided` from `REGISTRY_START_BLOCK` and rewrites each touched session from `getSession` / `getSignOff`; the cursor moves only after the range is stored. `GET /sessions` (officers only) lists them with state, creator and closer. No client can register or change a session. `GET /sessions/:id` still reads the chain on demand, so a check-in on a session the indexer has not reached yet still works. If `REGISTRY_START_BLOCK` is unset the indexer starts at the current block and earlier sessions are listed only after someone opens them |
| Void is governance only | 🔧 | `voidSession(id)` is callable by the Timelock alone. A voided session counts for timepoints before `voidedAt` and not after, so `getPastVotes` / `getPastTotalSupply` snapshots and existing proposals do not change. Cost stays proportional to confirmed sessions; the void itself is one storage write |
| Rejecting stays Pending-only | 📝 | An officer can still reject only a Pending session; once confirmed, only a passed proposal can void it (#113) |

## 6. Contracts

| Feature | Status | Details |
|---|---|---|
| Timelock is the only registry admin | 🔧 | `_grantRole` / `_revokeRole` overrides; the deploy script verifies the handoff |
| Officer floor of 2 | 🔧 | Covers revoke and renounce; invariant-tested |
| Bounded governance parameters | 🔧 | Voting delay 1 h–7 d · voting period 3–14 d · Timelock delay 1–7 d · quorum 5–30% · proposal threshold 10–1,000 (default 25) |
| Reachable quorum | 🔧 | `max(10% of supply, min(100, supply / 2))` at the proposal snapshot |
| Governor's Timelock is fixed | 🔧 | `updateTimelock` reverts |
| Pause blocks minting only | 🔧 | 14 days; each officer once per 30 days; unpause needs two officers or the Timelock |
| Gas bounds | 🔧 | Every officer and relay transaction under 10M gas (`Gas.t.sol`) |
| Audit | 🟡 | None yet. External review before mainnet |
| ⚠️ For the audit | | A passed proposal could revoke the Governor's own Timelock roles and end governance. Decide whether to prevent it |

## 7. Relay and transactions

| Feature | Status | Details |
|---|---|---|
| Gasless check-in | ✅ | The backend wallet pays mint gas. Tokens can be minted to a smart wallet that is not deployed yet |
| Session state read from the chain | ✅ | The registry decides whether a session exists and is `Open`; the backend mirrors it into Postgres and never creates or signs off sessions. A mint the registry rejects (`SessionNotOpen`, `SessionFull` ...) is marked `FAILED` at once, a paused registry leaves the check-in queued |
| Postgres-backed mint queue | ✅ | A `PENDING` row in `check_ins` is the queue entry; one worker mints the oldest first, 3 attempts with backoff, then reconciles against the chain. Run one backend instance |
| Sponsored voting | 🟡 | CDP Paymaster via Privy smart wallets. Members can always vote by paying gas themselves |
| Standing reads | ✅ | `standingOf` over `eth_call`, batched 25 accounts per Multicall3 request and cached 30 s per address. The whole leaderboard is cached 60 s and shared by all requests (one chain read a minute); if a refresh fails, the last ranking is served for at most 10 min, then `503`. A single-account failure is `503`, never shown as zero or ranked. Each account read walks every confirmed session (about 10k gas each, §5), so a 25-account chunk is far under a node's `eth_call` gas cap for hundreds of sessions. If the club outgrows that, the fix is a contract-side checkpoint, not more caching |
| Relay key rotation | 🔧 | Pause, then a governance proposal rotates `RELAY_ROLE` (see `smart-contract/DEPLOY.md`) |

## 8. Backend API

| Feature | Status | Details |
|---|---|---|
| Zod validation on request bodies | ✅ | `validate()` middleware |
| Uniform errors, no stack traces | ✅ | `{ error: { code, message } }` |
| Officers listed from the chain only | ✅ | `GET /admin/roles` reads `ADMIN_ROLE` members from the registry. The old `admin_roles` table is dropped, so no stored row can name an officer |
| Admin auth checks the chain and fails closed | ✅ | `adminMiddleware` reads the officer's smart-wallet `ADMIN_ROLE` on the registry on every request; an RPC failure is `503`, not access |
| No role-change route | ✅ | `GET /api/v1/admin/roles` is read-only (#82) |
| CORS | ✅ | Exact-match allowlist from `CORS_ORIGINS` (#80) |
| Security headers | ✅ | `helmet`; only the public SVG art routes are cross-origin embeddable (#81) |
| Structured logging | ✅ | pino; no `console.log` |

## 9. Data and privacy

| Feature | Status | Details |
|---|---|---|
| No PII on public endpoints | ✅ | Public `GET /members` strips email and linked accounts; PII only behind the admin gate |
| Raw emails are not stored | ✅ | The backend keeps only the keyed hash. Privy holds the address; it is read per request and never put in the database or on a public endpoint |
| Wallet address as public identity | ✅ | Vault and stats are public by address and carry no PII |
| Secrets only in env vars | ✅ | Never committed; `.env.example` holds placeholders |

## 10. Frontend and operations

| Feature | Status | Details |
|---|---|---|
| No secrets in the client | ✅ | Only `NEXT_PUBLIC_*` values |
| Security headers | ✅ | `frame-ancestors 'none'`, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (#81) |
| Fail fast without Privy config | ✅ | `next.config.mjs` fails dev and build when `NEXT_PUBLIC_PRIVY_APP_ID` is missing (#49) |
| CI | ✅ | Contract tests, backend build and tests, frontend build and typecheck |
| Testnet first | ✅ | Base Sepolia; mainnet only after a pilot and an audit |
| Relay balance monitoring | ✅ | Backend warns below `RELAY_MIN_BALANCE_ETH` |

## Open decisions

- The officer-attests-attendance, attendance-elects-officers loop is bounded by the 12-hour cap and `voidSession`, not removed (#113).
- Document what happens after an election result, given the school's own rules (#114).
- `.edu` gating and one account per email (#71).
- Who funds officer wallets, and the paymaster's gas caps against the 4M-gas read at 400 sessions.
- Whether a passed proposal may revoke the Governor's own roles.
