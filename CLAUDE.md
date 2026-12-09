**ALWAYS RESPOND IN ENGLISH**

## Club DAO design authority

The member-facing design is `README.md`; contract rules are `smart-contract/CLAUDE.md`; the trust model is `SECURITY.md`. The voting power is called **Standing** (never "Rep"). Open design questions: #113, #114.

## Rules
- Run independent tool calls in parallel
- Never create files unless strictly required; always prefer editing existing files
- Never proactively create `.md` or README files
- Do what was asked; nothing more, nothing less

## Stack
- Smart contract: Solidity/Foundry — use `~/.foundry/bin/forge` (`/usr/bin/forge` is an unrelated binary)
- Frontend: Next.js 14 (App Router) / TypeScript / Tailwind / Privy / viem
- Backend: Node.js / Express / TypeScript / PostgreSQL / Prisma
- Chain: Base Sepolia (testnet) → Base Mainnet

