# The question runs on Surfpool (Sprint 56, lane `qp`)

Every covered question, end to end on an OFFLINE surfnet (no fork read, no cluster): the switch plan with the admin's setters (each
read back), the opening, the joins, the records, the resolution, the review (the team's confirm, the 12-hour window crossed, or a
contest at stage 1), the tallies, the snapshot, every payment and the close, with each wallet's lamports and USDC units set against
the SDK's own math and the units counted before and after. Not a CI step (the TypeScript job has no room): run it by hand.

```
bun run build:program
SURFPOOL=1 ~/.cache/bt-orch/heavy.sh bun run surfpool:questions --only 63            # SOL and USDC; --currency sol|usdc for one
bun run surfpool:questions --list                                                     # the matrix
bun run surfpool:questions --markdown                                                 # this table
```

Founder's order of 2026-12-04: nothing devnet-specific is built; captured MAINNET bytes are used where `tests/fixtures` holds them
(Pyth BTC, ETH and SOL; the JitoSOL and bSOL stake pools). "In the mainnet build today" says what `programs/brot-markets` compiles
under `--features mainnet`: every kind and format below is behind `question-formats` or `ledger-post`, which `mainnet` refuses at
compile time (QUESTION-FORMATS-SPEC 12), so none of them is in it.

Surfpool 1.5.0 (CI pins 1.6.0) never sets `Clock.epoch_start_timestamp` (it reads 0), and a write to the sysvar is overwritten at the
next slot, so a run that reads an epoch's start (51, 55, 76, 93) writes it just before each transaction (`world.ts` `pin`).

| Q | Question | On | Source | Bytes | In the mainnet build today | LiteSVM reference | Run | Part |
|---|---|---|---|---|---|---|---|---|
| 50 | devnet reaches slot N before a date | kind 9 | Clock sysvar | surfnet's own Clock (no capture) | no: `question-formats` (refused by `mainnet` at compile time) | questions-clock.test.ts | `--only 50` | A |
| 51 | epoch N starts before a date | kind 9 | EpochSchedule + Clock | surfnet's own sysvars; Clock.epoch_start_timestamp is 0 on Surfpool 1.5.0 | no: `question-formats` (refused by `mainnet` at compile time) | questions-clock.test.ts | `--only 51` | A |
| 52 | a validator passes 3% of the stake | kind 10 | vote account + epoch stake | vote-mainnet-top (mainnet), on Mollusk | no: `question-formats` (refused by `mainnet` at compile time) | questions-stake-share.test.ts, Mollusk | `--only 52` | B |
| 53 | SOL rises more than ETH over a week | kind 19, F3 | Pyth prices (K8 proofs) | pyth-{btc,eth,sol}-usd-mainnet (mainnet) | no: `question-formats` (refused by `mainnet` at compile time) | questions-cake-price.test.ts | `--only 53` | A |
| 54 | BONK rises more than WIF | kind 19, F3 | Pyth prices | pyth-{bonk,wif}-usd-mainnet, on the host (values_cake_bounds.rs); the surfnet runs the refusal | no: `question-formats` (refused by `mainnet` at compile time) | questions-cake-guards.test.ts | `--only 54` | A |
| 55 | whose stake pool's yield grows more | kind 19, F3 | stake pools | stakepool-{jitosol,bsol} (mainnet) | no: `question-formats` (refused by `mainnet` at compile time) | questions-cake-pools.test.ts | `--only 55` | A |
| 63 | which rises most this week | pot F4 | Pyth prices | pyth-{btc,eth,sol}-usd-mainnet (mainnet) | no: `question-formats` (refused by `mainnet` at compile time) | questions-pot-cycle.test.ts | `--only 63` | A |
| 71 | where SOL closes on a date, in ranges | pot F5 | Pyth price level | pyth-{btc,eth,sol}-usd-mainnet (mainnet) | no: `question-formats` (refused by `mainnet` at compile time) | questions-pot-ranges.test.ts | `--only 71` | A |
| 76 | a devnet epoch's average slot time | pot F5 | Clock | surfnet's own Clock; epoch_start_timestamp is 0 on Surfpool 1.5.0 | no: `question-formats` (refused by `mainnet` at compile time) | questions-pot-clock.test.ts | `--only 76` | A |
| 79 | guess SOL's close | pot F7 | Pyth price | pyth-{btc,eth,sol}-usd-mainnet (mainnet) | no: `question-formats` (refused by `mainnet` at compile time) | questions-guess.test.ts | `--only 79` | A |
| 85 | SOL reaches a price before BTC | pot F8 | Pyth prices (touch proofs) | pyth-{btc,eth,sol}-usd-mainnet (mainnet) | no: `question-formats` (refused by `mainnet` at compile time) | questions-race.test.ts | `--only 85` | A |
| 86 | which rises 10% first | pot F8 | Pyth prices (touch proofs) | pyth-{btc,eth,sol}-usd-mainnet (mainnet) | no: `question-formats` (refused by `mainnet` at compile time) | questions-race.test.ts | `--only 86` | A |
| 90 | in which period devnet passes slot N | pot F9 | Clock | surfnet's own Clock | no: `question-formats` (refused by `mainnet` at compile time) | questions-when.test.ts | `--only 90` | A |
| 93 | which day epoch N starts | pot F9 | Clock | surfnet's own Clock; epoch_start_timestamp is 0 on Surfpool 1.5.0 | no: `question-formats` (refused by `mainnet` at compile time) | questions-when-epoch.test.ts | `--only 93` | A |
| 97 | how many end higher | pot F10 | Pyth prices | pyth-{btc,eth,sol}-usd-mainnet (mainnet) | no: `question-formats` (refused by `mainnet` at compile time) | questions-new-formats.test.ts | `--only 97` | A |
| 98 | the order of the changes | pot F11 | Pyth prices | pyth-{btc,eth,sol}-usd-mainnet (mainnet) | no: `question-formats` (refused by `mainnet` at compile time) | questions-new-formats.test.ts | `--only 98` | A |
| 107 | program A collects more fees than B | kind 19, R3 | LedgerRules + poster | none captured; the poster writes | no: `ledger-post` (compiled out of mainnet) | questions-ledger*.test.ts | `--only 107` | B |
| 108 | program A burns the most fees | kind 19, R3 | LedgerRules + poster | none captured | no: `ledger-post` | questions-ledger*.test.ts | `--only 108` | B |
| 112 | burned fees over or under N | kind 19, R3 | LedgerRules + poster | none captured | no: `ledger-post` | questions-ledger*.test.ts | `--only 112` | B |
| 121 | successful non-vote transactions at least N | kind 19, R3 | LedgerRules + poster | none captured | no: `ledger-post` | questions-ledger*.test.ts | `--only 121` | B |

