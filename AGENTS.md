# AGENTS.md — Review & contribution guidelines

Onchain Club Protocol (OCP): a DAO for a university club. Members check in with signed QR codes and receive soulbound attendance tokens; once two officers confirm a meeting, each token is worth Standing (10, halving every 180 days), and Standing is voting power. Design: `README.md`. Trust model and review checklist: `SECURITY.md`.

## Stack
- `smart-contract/` — Solidity ^0.8.24, Foundry, OpenZeppelin v5. Use `~/.foundry/bin/forge` (`/usr/bin/forge` is an unrelated binary).
- `backend/` — Node.js, Express, TypeScript, PostgreSQL + Prisma, viem. The mint queue is the `check_ins` table.
- `frontend/` — Next.js 14 App Router, TypeScript, Tailwind, Privy, viem, TanStack Query.
- Chain: Base Sepolia → Base Mainnet.

Each package has a `CLAUDE.md` with its conventions and FORBIDDEN list. Treat those as binding review rules.

## Review priorities (in order)
1. **Security** — run the checklist in `SECURITY.md`. Any change to keys, roles, signatures, Standing or auth must update `SECURITY.md`.
2. **Correctness** — on-chain/off-chain consistency (DB `check_ins` vs contract state), error paths, retries, nonce handling in the relay.
3. **No fabricated data** — the UI shows real data or an honest empty state. Flag hardcoded stats and placeholder claims.
4. **Conventions** — package `CLAUDE.md` rules (no `any`, no `console.log`, Zod validation on every endpoint, custom errors and events in contracts, `s_` storage prefix).
5. **Tests** — every new public contract function and every new endpoint has tests; contract changes include revert-path tests.

## Commands
```bash
cd smart-contract && ~/.foundry/bin/forge test
cd backend && npm run typecheck && npm test      # tests need a local Postgres
cd frontend && npm test && npm run typecheck && npm run lint && npm run build
```

## Naming
Call the voting power **Standing**. Do not reintroduce "Rep".
