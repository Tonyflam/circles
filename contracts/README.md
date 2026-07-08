# RoscaCircles — escrow contracts

Foundry project for the Circles mini app escrow. See the
[root README](../README.md) for design principles, deploy instructions, and
the go-live checklist.

```bash
forge build
forge test        # 30 tests: unit + fuzz + invariant suites
forge test -vvv   # verbose
```

- [src/RoscaCircles.sol](src/RoscaCircles.sol) — the escrow (no admin keys, atomic round settlement, pull-based refunds)
- [test/RoscaCircles.t.sol](test/RoscaCircles.t.sol) — unit + fuzz tests
- [test/invariant/RoscaInvariant.t.sol](test/invariant/RoscaInvariant.t.sol) — solvency invariant (handler-based)
- [script/Deploy.s.sol](script/Deploy.s.sol) — deployment script
