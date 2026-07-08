# Circles — savings circles for verified humans

Rotating savings circles (ROSCAs — tandas, susus, chamas, arisan, hui) as a
World App mini app. A fixed group of World ID-verified humans each contributes
a fixed amount every round; each round, one member takes home the entire pot.
Everyone receives the pot exactly once.

**Live in the World App Mini App Store:**
https://world.org/mini-app?app_id=app_8eef53bfb9bc6d7a5e610002243bfe23

**Escrow contract (World Chain mainnet, source-verified):**
[`0xfEA3E57A8e86830f388Ef6BBad729d1235DA4c44`](https://worldchain-mainnet.explorer.alchemy.com/address/0xfEA3E57A8e86830f388Ef6BBad729d1235DA4c44)

## Layout

| Path | What |
| --- | --- |
| [contracts/](contracts/) | Foundry project — `RoscaCircles.sol` escrow + unit/fuzz/invariant tests |
| [app/](app/) | World mini app — Next.js 15 + MiniKit (official template base) |

## The escrow (`contracts/src/RoscaCircles.sol`)

Trust-minimized by construction:

- **No admin keys.** No owner, no upgradability, no pause. Token allowlist is
  fixed at deployment.
- **Minimal escrow window.** The contract only ever holds the *current*
  round's contributions — the pot pays out atomically in the same transaction
  as the round's last contribution.
- **Creator pays first, collects last.** Payout order is join order shifted by
  one; the organizer carries the tail risk, not the invitees.
- **Fail-safe default path.** Miss a round deadline → anyone can mark the
  circle defaulted → every member who paid that round pulls their money back.
  Prior rounds are already settled. Nothing can be stranded.
- **Solvency invariant** (`test/invariant/RoscaInvariant.t.sol`): contract
  balance == outstanding current-round contributions + unclaimed refunds, at
  every reachable state, under thousands of randomized action sequences.

```bash
cd contracts
forge test          # 30 tests: unit + fuzz + 2 invariant suites
```

### Deploy

```bash
cd contracts
# World Chain Sepolia (4801) first, then mainnet (480).
# VERIFY token addresses at docs.world.org before mainnet — allowlist is immutable.
PERMIT2=0x000000000022D473030F116dDEE9F6B43aC78BA3 \
TOKENS=0x2cFc85d8E48F8EAB294be644d9E25C3030863003,0x79A02482A880bCE3F13e09Da970dC34db4CD24d1 \
forge script script/Deploy.s.sol --rpc-url https://worldchain-mainnet.g.alchemy.com/public \
  --account deployer --broadcast --verify
```

Token addresses above (verified live on World Chain mainnet): WLD
`0x2cFc…3003` (18 dp), USDC `0x79A0…24d1` (6 dp). Permit2 is canonical on both
mainnet and Sepolia.

## The mini app (`app/`)

Flows: **create circle** (token, amount, members 3–20, weekly/biweekly/monthly)
→ **share invite** (OS share sheet + World deep link) → **join** → **one-tap
contribute** (ERC-20 `approve` + `contribute` batched into a single user
operation) → **automatic rotating payout** → default handling with self-serve
refunds. Wallet auth (SIWE) and World ID verify come from the official
template; invite deep links auto-authenticate in place.

```bash
cd app
npm install
npm run dev   # then expose via ngrok and register in the Developer Portal
```

### Go-live checklist

1. Deploy `RoscaCircles` to World Chain Sepolia → mainnet; put the address in
   `app/.env.local` (`NEXT_PUBLIC_ROSCA_ADDRESS`).
2. Developer Portal ([developer.worldcoin.org](https://developer.worldcoin.org)):
   create the app → copy `NEXT_PUBLIC_APP_ID`, `AUTH_SECRET`, RP keys into
   `.env.local`.
3. Portal → **Configuration → Advanced**: add the escrow address (and WLD +
   USDC token addresses) to **contract entrypoints**, or `sendTransaction`
   will be rejected.
4. Deploy the app (any HTTPS host), set the URL in the portal, submit for
   App Store review.

## Status

- [x] Escrow contract — 30/30 tests green (unit, fuzz, invariants)
- [x] Deployed & source-verified on World Chain mainnet (`0xfEA3…4c44`)
- [x] Mini app live in production
- [x] **Approved in the World App Mini App Store** (July 2026)
- [x] Contribution-reminder notifications (opt-in, deadline-triggered)
