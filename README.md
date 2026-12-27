# Onchain Club Protocol (OCP)

A DAO for a university club. Showing up earns **Standing**, Standing is voting power, and members vote on officers, budgets and club decisions. Standing cannot be bought, sold, transferred or delegated, and it fades if you stop participating.

## How it works

1. An officer starts a meeting. The club app shows a QR code that refreshes every few minutes.
2. Members scan it and sign in with email, Google or a passkey. A wallet is created for them and the club pays gas, so nobody needs crypto.
3. Each member receives a soulbound **attendance token** for that meeting.
4. One officer closes the meeting and a **different officer confirms it**. Only confirmed meetings count.
5. **Standing** = 10 for every confirmed attendance, halving every 180 days. Attend weekly and you settle near 376. Attend monthly and you settle near 92. Stop coming and it fades, but your attendance history is permanent. At most one session per 12 hours earns Standing club-wide; a second one confirmed inside that window still records attendance but is worth nothing. Governance can void a confirmed session going forward. You need 25 Standing to propose, which is three recent attendances.
6. Members vote with their Standing. A decision takes about four days: 1 hour to read a proposal, 3 days to vote, 1 day before it executes.

Standing is meant to decide event and trip priority, who is eligible to run for officer, and budget votes. Today the chain enforces votes and officer changes. The rest is club policy.

## Status

| Piece | State |
|---|---|
| Contracts (`AttendanceRegistry`, `ClubGovernor`, `ClubTimelock`) | Built and tested, **not deployed or audited** |
| Backend and frontend | Running against the **legacy** attendance contract; not yet moved to the new registry |
| `.edu` email gating | Next ([#71](../../issues/71)) |
| Open design questions | Officer collusion ([#113](../../issues/113)), what happens after an election ([#114](../../issues/114)) |

Next steps: move the backend and frontend to the new registry, add `.edu` gating, run a Base Sepolia pilot, then an audit before mainnet.

## Structure

- `smart-contract/` Solidity + Foundry: the registry (which is also the voting token), Governor and Timelock.
- `backend/` Node, Express, TypeScript, PostgreSQL + Prisma: QR signing and the gasless mint relay.
- `frontend/` Next.js 14, Privy, viem, Tailwind.
- `SECURITY.md` trust model, keys and the review checklist.

## Quick start

- Contracts: `cd smart-contract && ~/.foundry/bin/forge test`
- Backend: `cd backend && npm i && npm run dev` (needs Postgres; copy `.env.example`)
- Frontend: `cd frontend && npm i && npm run dev`

CI runs contract tests, backend build and tests, and the frontend build on every PR.
