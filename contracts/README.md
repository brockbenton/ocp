# Smart contracts

Built with [Foundry](https://book.getfoundry.sh/) for Base. Conventions are in [CLAUDE.md](CLAUDE.md), deployment is in [DEPLOY.md](DEPLOY.md).

- `AttendanceRegistry`: soulbound ERC-1155 attendance tokens, two-officer sign-off, and Standing (it implements `IVotes`, so it is the voting token).
- `ClubGovernor` and `ClubTimelock`: Standing-weighted voting with a delayed, cancellable execution step.
- `libraries/DecayMath`: the half-life math.

Built and tested, **not deployed or audited**.

```shell
forge build
forge test
forge build --sizes --skip test --skip script
forge fmt
```
