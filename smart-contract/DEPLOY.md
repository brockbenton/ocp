# Deploying the club

Not yet run on any public network. Do not deploy before the open design issues ([#113](../../../issues/113), [#114](../../../issues/114)), the parameter review and an audit are done. Mainnet needs an explicit go-ahead from the owner.

Always confirm the target network (Base Sepolia or Base Mainnet) before any on-chain action. Sign with an encrypted keystore (`--account <name>`). Variables are in `.env.example`.

## 1. Pre-flight

```bash
cd smart-contract
~/.foundry/bin/forge build
~/.foundry/bin/forge test
```

Both must pass with no errors. Do not deploy with a failing test.

## 2. Deploy

Use a deployer wallet that is neither an officer nor the relay.

```bash
forge script script/DeployClub.s.sol --rpc-url <RPC> --account <deployer> --broadcast --slow --verify
```

The script deploys the Timelock, registry and Governor, gives the Governor its Timelock roles, renounces the deployer's admin role, and then checks the result. It reverts the whole deployment unless:

- the deployer holds no role anywhere,
- the Timelock is the registry's only admin,
- only the Governor can propose, and only the Governor and guardian can cancel,
- anyone can execute.

The guardian must be a contract (a Safe) unless `ALLOW_EOA_GUARDIAN=true`, which is for test networks only.

## 3. After deploying

1. Record the three addresses in `addresses.json` and update the backend and frontend environments.
2. Fund the relay and each officer wallet with a little Base ETH (or point the paymaster at the registry and Governor).
3. After the first officer-election proposal executes, the guardian renounces `CANCELLER_ROLE`. After 120 days anyone can call `ClubTimelock.expireGuardian()`.

## Everyday changes

- **Officers and the relay change only by proposal.** A proposal calls `grantRole` / `revokeRole` on the registry through the Timelock. Grant the new officer before revoking the old one, because the registry never allows fewer than two officers.
- **Token metadata** is set by any officer from their own wallet: `setBaseCid` and `setSessionMetadata`.
- **Governor settings** change by proposal, within the bounds in `ClubGovernor`.

## Incident runbook

- **Relay key leaked:** any officer calls `pauseMinting()` (14 days; each officer once per 30 days). Reject affected Pending sessions with `rejectSession`. Pass a proposal that revokes the old relay and grants a new one; the whole cycle is about four days, well inside one pause. Pause does not block confirming or rejecting sessions that are already Pending.
- **A session was wrong:** while it is Pending any officer can `rejectSession`. Once it is confirmed only governance can undo it: pass a proposal calling `voidSession(id)` on the registry (Timelock only). It stops counting from the execution time; earlier votes and snapshots are untouched. A session confirmed within 12 hours of the last counted one counts for nothing on its own. See [#113](../../../issues/113).
- **Officer lost or compromised:** a proposal grants the replacement, then revokes the old officer.
- **Sponsored voting down:** members can vote directly by paying gas themselves (`castVote`).
- **Limits:** two colluding officers can confirm fabricated sessions and can unpause each other. See `SECURITY.md`.
- **Funding:** keep the relay balance small; the backend warns below `RELAY_MIN_BALANCE_ETH`. Top up from a cold wallet.
