# Smart Contract — Rules & Conventions

## Stack
- **Solidity ^0.8.24**, Foundry (`~/.foundry/bin/forge`; `/usr/bin/forge` is an unrelated binary)
- **OpenZeppelin Contracts v5**: ERC-1155, AccessControlEnumerable, Governor, TimelockController
- **Base Sepolia** (testnet) → **Base Mainnet**

## Project structure
```
src/
  AttendanceRegistry.sol   # soulbound ERC-1155 ATs, two-officer sign-off, Standing (IVotes)
  ClubGovernor.sol         # OZ Governor, bounded settings, reachable quorum floor
  ClubTimelock.sol         # OZ TimelockController, bounded delay, guardian cancel + expiry
  libraries/DecayMath.sol  # fixed-point half-life decay
  interfaces/IAttendanceRegistry.sol
test/                      # one file per contract, plus Gas, invariant and deploy tests
script/
  ClubDeployment.sol       # the bootstrap, shared by the script and the tests
  DeployClub.s.sol
```

## Design
- **Standing is not a token.** It is computed from attendance tokens: 10 (`STANDING_PER_ATTENDANCE`,
  18-decimal fixed point) per **confirmed** attendance, halved every `HALF_LIFE` (immutable,
  30–3650 days, default 180). `registry.standingOf(a)` and the `IVotes` reads all use it.
- **Two-officer sign-off on the AT.** `closeSession(id)` (officer A) stops minting, Pending.
  `confirmSession(id)` (a different officer, or the Timelock) makes the session count from that
  moment. `rejectSession(id)` (any officer or the Timelock) rejects a Pending session. Pending never
  expires. Unconfirmed and rejected sessions count for nothing.
- **One earning session per 12 hours (`SESSION_WINDOW`).** A session confirmed inside the window
  after the last *counted* session is still `Confirmed` but counts for nothing (`SessionNotCounted`).
  Empty sessions do not use the window; a void does not free it.
- **`voidSession(id)` is Timelock only** (never officers). Forward-looking: a voided session counts
  for timepoints `< voidedAt`, so past snapshots do not change. Status becomes `Voided`. Only a
  counted session can be voided; one write, reads stay O(confirmed sessions).
- **Stable snapshots without checkpoints.** A session's tokens cannot change after it closes and
  it counts only from `confirmedAt` (and until `voidedAt`), so `getPastVotes` / `getPastTotalSupply(t)` recompute exactly.
  Total Standing equals the sum of every member's Standing, because attendees of a session decay
  identically. Reads walk confirmed sessions (about 10k gas each); see `Gas.t.sol`.
- **Soulbound, no delegation.** `_update` reverts on transfer, `setApprovalForAll` reverts,
  `delegates(a) == a`, `delegate` / `delegateBySig` revert. Tokens mint via `_update` with no
  receiver hook, so a contract recipient cannot revert a batch.
- **Sessions:** `createSession(id, date, name, semester, maxAttendees, metadataCid)` by an
  officer, no time limits, `1 ≤ maxAttendees ≤ 300`. `mintBatch` ≤ 200 and skips duplicates.

### Roles
```
DEFAULT_ADMIN_ROLE  ClubTimelock only. Set in the constructor; cannot be granted elsewhere or revoked.
ADMIN_ROLE          Officers (own wallets): createSession, closeSession, confirm/reject, metadata,
                    pause. At least 2, enforced in _revokeRole (covers renounce). Never the Timelock.
RELAY_ROLE          Backend relay: mint / mintBatch only. Cannot create Standing.
Timelock also alone: voidSession.
```
Timelock: PROPOSER = Governor only; CANCELLER = Governor + guardian Safe; EXECUTOR = `address(0)`.
The deployer is a temporary Timelock admin during `DeployClub` and renounces before it returns.

### Governance (`ClubGovernor`)
- Clock: ERC-6372 timestamp mode; all durations in seconds.
- Defaults: voting delay 1 h ∈ [1 h, 7 d] · voting period 3 d ∈ [3 d, 14 d] · Timelock delay
  1 d ∈ [1 d, 7 d] · proposal threshold 25 ∈ [10, 1,000] · quorum 10% ∈ [5%, 30%].
- Quorum = `max(numerator × supply, min(100, supply / 2))` at the proposal snapshot.
- Every setter governance can reach is bounded in an override. `updateTimelock` reverts.
- Pause: any officer, 14 days, once per officer per 30 days; unpause needs two officers or the
  Timelock. Blocks minting only.

## Conventions
- Custom errors (not `require` strings), events for every state change, `SCREAMING_SNAKE_CASE`
  constants, `s_` prefix for storage variables.
- Every public function has a test, including revert paths. Named tests:
  `test_mint_revertsIfAlreadyCheckedIn()`. Fuzz numeric inputs.
- Deploy with `forge script`; plain constructors, no initializers, no clones, no proxies.
- Optimizer on (200 runs). `forge build --sizes`: every contract under 24,576 bytes.
- Every officer or relay transaction stays under 10M gas; cover with a gas test.
- Deployed addresses go in `addresses.json` at the repo root. Never deploy from a personal wallet.

## FORBIDDEN
- Upgradeable proxies
- `tx.origin` for auth
- `block.timestamp` for access control. It is allowed for durations, decay, the clock and pause
  windows. Do not add time limits on creating sessions.
- Storing off-chain data on-chain (metadata belongs on IPFS)
- `selfdestruct`
- Governance parameters without on-chain bounds

## Commands
```bash
forge build
forge build --sizes
forge test -vvv
forge script script/DeployClub.s.sol --rpc-url <RPC> --account <name> --broadcast --verify
```

## Environment (`.env`)
See `.env.example`.
