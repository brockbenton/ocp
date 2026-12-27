# Frontend — Rules & Conventions

## Club DAO

See `../README.md` for the design. Voting power is called **Standing**.

## Stack
- **Next.js 14** (App Router, `app/` directory)
- **TypeScript** — strict mode, no `any`
- **Tailwind CSS** — UI primitives live in `components/ui/`
- **Privy** (`@privy-io/react-auth`) — wallet connection, social login, Coinbase Smart Wallets (`SmartWalletsProvider`); officers send registry calls from their smart wallet, never through the backend
- **viem** — chain definitions and typed addresses
- **TanStack Query** (`@tanstack/react-query`) — all async data fetching and caching

## Project Structure
```
frontend/
  app/                    # Next.js App Router pages
    admin/                # Admin-only pages (role-gated)
    check-in/             # QR scan + check-in flow
    vault/                # Member's token gallery
    stats/                # Personal attendance stats
  components/
    ui/                   # Shared UI primitives
    shared/               # Reusable app-level components
    features/             # Feature-specific components (check-in/, vault/, admin/)
  lib/
    api/                  # Typed fetch wrappers for backend API
  hooks/                  # Custom React hooks
  types/                  # Shared TypeScript types/interfaces
  test/                   # Vitest + Testing Library (`npm test`)
```

## Conventions

### Components
- One component per file. Filename = PascalCase component name.
- Co-locate styles with the component (Tailwind only — no CSS modules, no inline styles).
- Server Components by default. Add `"use client"` only when needed (event handlers, hooks, browser APIs).
- Props interfaces named `{ComponentName}Props`, defined directly above the component.

### Data Fetching
- All API calls go through typed wrappers in `lib/api/` — never raw `fetch` in components.
- Use TanStack Query for all async data. No `useEffect` + `useState` for data fetching.
- Query keys are defined as constants in `lib/api/queryKeys.ts`.

### Contract Interaction
- Check-ins are signed (EIP-712) and the backend relay mints. Members' only direct writes are Governor calls (`hooks/useGovernorWrite.ts`: vote, propose, queue, execute), sent from their own smart wallet, never on their behalf.
- Officers send their own registry calls from their own smart wallet (`hooks/useOfficerActions.ts`); the paymaster pays gas, and the backend only reads the result. Live reads (pause state, proposals, votes) use `lib/chain.ts`. Proposals come from the Governor's `ProposalCreated` logs (`lib/governance/read.ts`), not the backend; the ABI slice is `lib/governor.ts`.
- Never enable Privy delegated actions or session signers.
- The contract address comes from `CONTRACT_ADDRESS` in `lib/constants.ts` (env var, never hardcoded).

### Auth / Wallet
- Use `usePrivy()` and `useWallets()` from Privy everywhere. Never access `window.ethereum` directly.
- Gate admin pages with role check from backend — do not trust on-chain role reads alone for UI gating.
- Wallet address is always lowercase (`address.toLowerCase()`).

### Error Handling
- All API errors are typed (never `catch (e: any)`).
- User-facing errors display inline — no raw `alert()`.
- Loading states are always handled — no unhandled suspense boundaries.

## FORBIDDEN
- `any` type — use `unknown` and narrow, or define proper types
- `console.log` in committed code — use a logger utility
- Hardcoded contract addresses or API URLs — use env vars (`NEXT_PUBLIC_*`)
- Direct DOM manipulation outside of refs
- `useEffect` for data fetching — use TanStack Query

## Environment Variables
```
NEXT_PUBLIC_PRIVY_APP_ID
NEXT_PUBLIC_CONTRACT_ADDRESS
NEXT_PUBLIC_API_URL
NEXT_PUBLIC_RPC_URL   # optional; overrides the public Base Sepolia RPC for live reads
NEXT_PUBLIC_GOVERNOR_ADDRESS     # optional; governance pages stay off without it and the start block
NEXT_PUBLIC_TIMELOCK_ADDRESS     # optional
NEXT_PUBLIC_GOVERNOR_START_BLOCK # the Governor's deploy block; proposals are read from logs from here
```

