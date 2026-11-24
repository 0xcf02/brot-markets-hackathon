# Keeper (Sprints 06 and 07; keeper v5, Sprint 31)

## Keeper v5 (Sprint 31)

- **Mainnet-capable.** `KEEPER_CLUSTER` is `devnet`, `local` or `mainnet`; the start reads the RPC's genesis hash and
  refuses another cluster (`cluster-check.ts`), so a mistyped URL never sends on the wrong one. The program id is the
  SDK's. On mainnet, price campaigns still need the keeper's own proofs through Hermes (the paid plan, the founders'
  decision): not built here.
- **The new settlement steps** (`settle-plan-v5.ts`, `settle-v5.ts`): each finalized campaign's open `PrizeSponsor`s get
  `settle_sponsor_prize` (the close waits for `sponsors_open` = 0); each voucher past its expiry gets `voucher_reclaim`,
  back to its stored loader; the Turbo is paid or refunded inside `settle_entry`, which takes its new fee-vault account
  through an injected builder once one exists. Each step's builder is **injected** (`v5-builders.ts`): while the
  instruction is a stub (`settle_sponsor_prize` until Sprint 26, `voucher_reclaim` and the fee vault until 27,
  `house_open_campaign` until 25) its step is off, never planned into a transaction, and the start's `v5-steps` line names
  it. The rule: the P sprint that lands an instruction lands its builder in `@brot/sdk/tx`, and the O lane's sprint then
  active (31, 32 or 33) wires it into `SDK_V5_BUILDERS`. Since Sprint 33 all four are wired, none off; the house
  opening through an adapter (the opener by address, the config's question grid).
- **The house opener** (`KEEPER_MODE=house`, `house-*.ts`): its own process, unit (`deploy/vps/brot-house-opener.service`,
  identity `brot-house`, health on 127.0.0.1:4211) and key (the config's `house_opener`, a role that can do nothing but
  open and cancel house campaigns). Each cycle it opens the due periods of the team's schedule (`KEEPER_HOUSE_SCHEDULE`;
  `house-schedule.example.json`, placeholder values), in the kinds the config opens to the house: it persists the
  period's id first (`KEEPER_HOUSE_STATE`), looks for the campaign on-chain, then simulates and sends, so a retry never
  opens twice; `house_open_failed` (its runbook in `deploy/vps/runbooks/`) names a refusal or a failure. Since Sprint
  36 (lane s36f1) a transient refusal (`house-retry.ts`: a stale or wide price, the pause, the config changed, a target
  too close to the price) keeps the period pending with the same id and is tried again after 30 s, 1, 2, 4, 8 and then
  10 minutes, at most 8 tries and never once too late for the minimum duration; only a permanent refusal, or the last
  try, raises `house_open_failed`. The settlement keeper needs the same `KEEPER_HOUSE_SCHEDULE` for its watch. Since Sprint
  33's fix round the house opener's openings raise no `team_key_opening` alert only when the schedule the watch read at
  start (`KEEPER_HOUSE_SCHEDULE`) expects them (a due period with every term the house cycle sends: kind, direction, feed, metric account, target, epoch and
  deadline; and only the first opening of each item's period, `house-expected.ts`); any
  other opening by that key raises it, and every opening counts in `openings_per_hour` [PROP]; a
  `DbcGraduated` item cannot be scheduled yet (the schedule carries no pool config, which that kind's opening needs).

## USDC (Sprint 37, behind the switch)

The USDC switch is off in every build that ships: these paths run only for a campaign or voucher whose `currency` is
USDC (tested in Sprint 29's LiteSVM world, `tests/usdc-settle.test.ts`). A SOL campaign never reaches them.

- **The token tail** (`usdc-build.ts`): every settlement step of a USDC campaign is built by the SDK's builders with the
  mint the campaign's token vault holds (`["vault_token", campaign]`, read before anything is built), and a stored
  co-creator is passed to the creator share (in SOL too). A creator share pays now only its parts above zero not
  settled yet (`payoutsDue`); the co-creator's part is planned until settled, and the close waits for it and its reserve.
- **Batches of 6** (`settle-usdc.ts`, `USDC_SETTLE_BATCH`): 6 `settle_entry` with their tails fit 1,232 bytes, 7 do not
  (Sprint 29's measure); SOL keeps `KEEPER_SETTLE_BATCH` (up to 12).
- **The recipients' ATAs, read first** (`usdc-token.ts`, as the program's `token/payee.rs` reads them). **The keeper
  never opens an ATA** [FD 2026-10-31, Ronaldo; to review with the partners]: a step whose simulation would only hold a
  missing ATA's payout back (`PayoutReserved`) is held, logged once (`payout-held`), and neither sent nor simulated
  again while the ATA stays missing; each cycle's batched read re-checks the ATA, and the step is sent once the recipient
  (or anyone) opens it. A landed reserve (the ATA closed after the read) is no progress and is held the same way. A
  frozen or given-away ATA takes the escrow slots, alone in its transaction; so does a recipient that may flip its ATA's
  owner (one whose ATA moved between usable and escrow, or whose payout was refused for its slots, `usdc-state.ts`),
  since one flip would fail a whole batch (29b's L-02). A refusal of the slots (`EscrowRequired`,
  `TokenTailNotExpected`), in the simulation or on the cluster, is tried once more with the other slots (`usdc-land.ts`).
- **The escrow release** (`usdc-escrows.ts`): every escrow the keeper moved units into, and the indexer's owed escrows
  (`GET /api/v1/escrows`, paged at 500 by `offset`, at start and every 10 cycles, each row checked against its own
  derivation), are read each cycle with the recipient's ATA and released (`escrow_release`, alone) once that ATA is
  usable. A keeper with `KEEPER_SETTLE=on` refuses to start without `KEEPER_INDEXER_URL` (loopback) once the config has
  a USDC mint, so a restart never forgets an escrow.
- **The voucher reclaim and the sweep** (`reclaim-usdc.ts`, `sweep-usdc.ts`): a USDC voucher's units back to its loader
  (it waits while the loader's ATA is missing; the escrow if frozen) or to the fee vault's token account, as the program
  decides; the fee vault's token account of the config's mint swept to the fee recipient's ATA once it holds US$1 and
  that ATA is usable. `TokenFeesSwept` and `EscrowReleased` are decoded from the simulations, for the log.
- **`escrow_rent_low`** (`usdc-fee-vault-watch.ts`): once the config has a USDC mint, an alert when the fee vault's SOL
  above its minimum is below three escrow rents [PROP], both minimums read from the RPC. The keeper alerts; it never tops
  the fee vault up [FD 2026-10-31, Ronaldo; to review with the partners].
Watches the devnet program, resolves an open campaign when the program's reader says it can, and, when settlement is
switched on, carries every campaign through to its close. It keeps no state of its own beyond retry timers, alert
memory, since Sprint 37 its USDC recipients' readings, held payouts and known escrows, and since the RPC audit which
campaigns and vouchers exist between two listings; it re-reads the chain every cycle, and never creates an account
for anyone. Every 60 seconds it:

1. **reads in batches** (`chain.ts`): one head batch (`getMultipleAccounts`, 100 per call) of the config, the Clock
   sysvar, the fee vault, Pyth's SOL/USD account, the keeper's wallet, and what the campaign directory
   (`directory.ts`) hints: the house opener and the team keys, the campaigns it knows, their vaults, each open
   campaign's metric account (each address once) and what the last cycle's steps read (the USDC sweep's accounts, the
   escrows). The balances come from that batch. The campaigns are listed (`getProgramAccounts`) only at start, when the
   config account's bytes move (an opening or a finalize moves `open_campaigns`), when the house opener's or a team
   key's lamports move (a house opening pays the rent from one of them and moves no count), when a known campaign reads
   back closed, and at least every 5 minutes; the vouchers every 10 minutes (`voucher-book.ts`); the rent minimums once
   per process; Pyth's programs hourly. An idle cycle is one `getMultipleAccounts` (RPC audit, 2026-11-18: the shared
   key must fit Helius's Free plan);
2. **resolves** (`resolve.ts`): simulates `resolve_campaign` for the open campaigns worth it (`prefilter.ts`: past
   the deadline, or whose outcome the SDK's mirror says is knowable) and sends what the program accepts.

   Since round 2 (2026-11-20), the refusal hold (`refusal-hold.ts`) holds back a stable refusal of a price campaign's
   proof, such as `ProofStale` from a sponsored account longer than 60 s old. That proof is simulated again only when
   one of these changes: the account's bytes, the campaign's `eventSeq`, or the proof window. Otherwise it waits 30 s,
   doubled each time, up to 10 min. Before that, one devnet campaign on the FARTCOIN feed (which Pyth stopped writing on
   2026-11-17) was simulated every cycle: 5,760 `simulateTransaction` calls a day. `held` in the cycle's report counts
   the campaigns waiting;
3. **settles**, only with `KEEPER_SETTLE=on` (`settle-plan.ts`, `settle.ts`): tallies the joins (a YES price result
   once its proof is over 60 s old, as the program requires: until then an earlier proof can still move its cut-off
   back, `CutoffNotFinal`), in review and, since Sprint 37, while contested (the program tallies there since Sprint
   35's F-01, and every exit of a contest snapshots, `NotTallied`), finalizes after the window or a lapsed contest
   once every join is tallied, pays every entry, the creator share and the prize, collects the fee, closes the campaign and sweeps
   the fee vault, each step only when the campaign's state allows it and every destination the stored one. Off by
   default: whether the devnet keeper pays is the founder's decision;
4. **watches** (`chain-watch.ts`, `watch-rules.ts`, `pyth-watch.ts`): raises the alerts of `alert.ts`, each with its
   runbook in `deploy/vps/runbooks/`;
5. logs one JSON line per action and keeps the last cycle for `GET /healthz` on `127.0.0.1:4210`: the counts, the
   pending settlement work, `open_campaigns` against `max_open_campaigns`, the SOL held in the vaults, Pyth's
   programs, the keeper's balance, the mode and the settlement switch.

**The pace** (`pace.ts`, RPC round 3, 2026-11-23; `KEEPER_PACE=on`, off by default, the primary only). A cycle at
15 s reads one `getMultipleAccounts` (5,760 a day), and most find nothing: a price campaign's account changes only when
a price is written, about every 75 s. With the pace on, after a quiet cycle the keeper waits for the Pyth pusher's
`POST /wake` (sent after each landed write, `deploy/vps/v5-pyth-pusher/run.cjs`), or for the next turn on the clock (an
open campaign's deadline + 60 s, an in-review campaign's review end), at most `KEEPER_IDLE_MS` (40 s). It never runs
sooner than `KEEPER_CYCLE_MS` after the last cycle began. It keeps the 15 s cadence while a cycle tried a resolution,
the settlement has work or sent anything, the stage-1 re-read is configured, the pool task acted, an open campaign is
not a price campaign, one is past its deadline, or one is contested or settling. `pace` in the `cycle` line says which
(`quiet` when none). `scripts/vps/rpc-cadence.sh --pace` turns it on; it needs a pusher of round 3 or later.

The signal's body is the slot the write landed in (`wake-slot.ts`). The next head batch is read with `minContextSlot` at
the highest slot signalled since the last cycle, so a node a slot behind cannot answer with the account's previous bytes.
It is read so once: a node that has not reached the slot is read once without the bound, and the next cycle runs at 15 s
(`pace: slot`), which reads the write well inside its 60 s. `/wake` has no secret, so a forged slot costs one refused read
and one 15 s cycle, no more; it is routed only with `KEEPER_PACE=on` (otherwise 404). `KEEPER_IDLE_MS` is refused above
40000 and under `KEEPER_CYCLE_MS`.

Cycles a day, with our pusher writing about every 75 s (about 1,150 writes a day): each write's signal starts a cycle,
and the 40 s cap adds one between two writes, so about 2,300 a day instead of 5,760: about 3,460 `getMultipleAccounts` a
day fewer. Any cap from 37.5 s up to 75 s gives the same count; 40 s keeps an unsignalled write's age at its read under
about 45 s, inside the 60 s a proof lives.

Residual risk. A write the pusher does not signal is read only by the next cycle, at most 40 s later: Pyth's own hourly
SOL/USD push, another wallet using the permissionless push oracle, a feed outside the pusher's set, or a push that landed
after the pusher's lean send gave up on it. If such a write touches a target and a signalled write replaces it within
those 40 s, before any cycle reads it, that touch is lost. At the 15 s cadence the same loss needed a replacement within
15 s. The pace never runs hot for a feed the pusher does not write: the dead FARTCOIN feed (no writes since 2026-11-17,
its campaign void after 2026-12-12) would otherwise keep the keeper at 15 s.

The margin is thin. An unsignalled write is read at about 40 to 45 s of age. If that cycle's simulation fails for a
passing reason (an RPC error, a busy node), the retry comes 15 s later, at 55 to 60 s or more, and the proof can be past
its 60 s by then: the touch is lost. At the 15 s cadence the same retry came at about 30 s. A signalled write is not
affected: it is read within a second or two of landing.

A gap that predates the pace, in the price ledger and the indexer's feed evidence (they share the WebSocket code,
services/indexer/src/wake.ts): Kit 8.4 never reports a WebSocket the node closed cleanly. If the shared socket closes
so, every subscription on it goes silent, `live()` stays true, and the feeds fall back to their 120 s safety timer until
the 5-minute renewal opens them again. The keeper's pace does not use a WebSocket and is not affected.

**Landing** (`budget.ts`, `landing.ts`, `send.ts`): instructions are packed into transactions that fit 1,232 bytes;
a failing instruction is dropped from its batch by the simulation and recorded by the program's error name, the rest
go on; the compute-unit limit comes from the simulation with a margin, the priority fee from
`getRecentPrioritizationFees`, clamped by a floor, a ceiling per kind of instruction and a lamport cap; the same bytes
are sent again every 2 s until the blockhash expires. A transient RPC error is retried at once; a refused or failed
step waits one cycle, doubling up to an hour (`backoff.ts`). Every step is idempotent on the program's side: a second
keeper, or a retry, gets the program's refusal and nothing is paid twice.

## Standby mode (Sprint 07)

`KEEPER_MODE=standby` runs the same package on a second machine with its own wallet and RPC. It never sends while the
primary answers: a send is refused at the lowest point (`send.ts`), whatever the caller. Three loops run:

- **the watchdog** (`watchdog.ts`, `standby.ts`): every 5 minutes it probes the primary's `/healthz`. After 10 minutes
  of silence it asks for a restart up to 3 times, one watchdog interval apart (`POST /restart`, HMAC-SHA256 over the
  timestamp and the body). Then it takes over: from then on it sends, as long as the primary stays silent. Every step
  is an alert; today the only transport is the journal, because the email provider is a founder decision (D4);
- **the feed watcher** (`watcher.ts`): every 5 s it resolves open price campaigns, through the same send path;
- **the second read** (`second-read-pass.ts`, `second-check.ts`, `proof-tx.ts`): every campaign in review is checked
  once through RPC B. A price campaign is compared with the signed message of the transaction that wrote its proof at
  `posted_slot`; the other kinds go through the SDK's `recheck`. The journal names the origin that answered and says
  when it is the primary's own provider. A mismatch goes to the review queue (`review-queue.ts`) and alerts; a
  resolution still unchecked in the window's last hour is queued as unchecked.

The primary's `POST /restart` (`restart.ts`) writes a flag file only after a valid signature and a timestamp within 60
s; a root-owned systemd path unit restarts the keeper (`deploy/vps/`). The units in `deploy/vps/` run the keeper as
its own user with its secrets as systemd credentials (`KEEPER_KEYPAIR`, `KEEPER_RPC_URL_FILE`,
`KEEPER_RPC_URL_B_FILE`, `KEEPER_RESTART_SECRET_FILE`); not installed yet. Still open: the Hermes price stream, the
load run of 1,000 campaigns, the soak test.

## Run

```bash
cp services/keeper/.env.example /path/outside/repo/keeper.env   # then fill it there, never in the repository
set -a; . /path/outside/repo/keeper.env; set +a
bun services/keeper/src/main.ts          # KEEPER_DRY_RUN=1 simulates and never sends; KEEPER_SETTLE=on settles
curl -s http://127.0.0.1:4210/healthz
```

Tests: `bun test services/keeper` (no cluster). The settlement, two-keepers and second-read tests run the program's
binary in LiteSVM (`target/deploy/brot_markets.so`) behind an in-process RPC (`tests/kit/litesvm-rpc.ts`); the
second read's fixtures are devnet answers recorded by `scripts/capture-proof-tx.ts` (read-only).
