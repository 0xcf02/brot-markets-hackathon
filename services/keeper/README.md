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

## The question expansion (Sprint 46, lane qs)

QUESTION-FORMATS-SPEC 1.0.2 sections 3.4, 7.10, 9 and 18. Bits 9 and 10 and P-1's switch are off: nothing here acts on
devnet until Ronaldo switches each on.

- **Unknown events** (`event-watch.ts`, `unknown-events.ts`): both RPCs are wrapped so every simulation and every
  transaction the keeper reads (the landing, the contest's re-read, the sweep, the second read's search) is read for
  events the SDK does not decode (`KEEPER_CLUSTER` through the SDK's `clusterFromName`: `local` reads the devnet
  build [PROP]); each raises `unknown_event`, or `undecodable_event` for a known event whose enum value no variant
  names (its runbooks in `deploy/vps/runbooks/`), and the answer goes back unchanged, so the keeper goes on as before.
  Since Sprint 57 (A4) the keeper reads every event either build has, on either cluster, so a mainnet keeper no longer
  raises `unknown_event` for the question expansion's events: it raises one `event_ahead_of_build` per discriminator
  (the answer unchanged), and the start check of its cluster (`cluster-check.ts`) is what catches a wrong RPC.
- **Kinds 9 and 10** (`clock-rules.ts`, `clock-duty.ts`, `clock-aim.ts`, `slot-pace.ts`): the prefilter simulates them only
  once the program decides them (kind 9: its target reached, or past the deadline; kind 10: in or after its epoch, or
  past the deadline), never by the SDK's join lock. Kind 9's two duties are tested requirements: **YES** at a slot at or
  past N before the deadline, **NO** at the deadline's first second before the Clock reaches N (a late read becomes a NO
  flagged `met_late`, or `MissedWindow`, everything back [FD 2026-11-23, D2]). Each cycle plans first, before its
  resolve loop: from its own batched Clock read and the slot time measured by `getRecentPerformanceSamples` (clamped to
  the program's 200 to 1,000 ms; unreadable, the fast bound, alerted as `clock_duty_degraded`), it arms every campaign
  whose moment falls within five minutes [PROP], and one already decided at once. One timer serves every duty: it reads
  the Clock once for all those due, lands the decided ones in turn (nearest deadline first), and re-aims the rest,
  earlier the nearer the crossing is to the deadline (10% early far from it, half the wait within 30 s [PROP]), taking
  the faster of the measured pace and the one its own reads show. A failed read (a 429), a failed send or a `notYet`
  is retried while the duty matters: at the moment within a second, before it after half the time left (at most a
  minute). Every read counts against one budget per campaign per moment (40 [PROP]), kept across cycles; a Clock that
  does not move backs off to one read a minute. Spent, the moment goes back to the cycle (`clock_duty_degraded`). A
  standby whose gate is closed reads nothing; `/healthz` lists the armed duties (`duties`). An epoch target counts on
  the 432,000-slot schedule [FD 2026-11-23, D1]. Kind 10 resolves inside its epoch, from its first slot.
- **The RPC budget:** beyond five minutes of a moment nothing is read for these duties; the pace is read at most once
  every 6 hours to plan and every 10 minutes while a duty fires (a failure kept 10 minutes). A moment costs 7 to 13
  Clock reads in the tests (0.8× to 1.25× the real pace, armed 1 to 4.5 minutes ahead) plus the resolution; campaigns
  of one moment share them (`tests/clock-duty.test.ts`, `tests/clock-duty-retry.test.ts`).
- **The second read** (`second-check-clock.ts`, `clock-place.ts`): kind 10 is final with nothing compared, as kind 4
  is; kind 9 on a slot target re-derives its verdict from its own `CampaignResolved` (the Clock's slot and time at the
  read) by the program's placement rule, a final match or mismatch; an epoch target is final. Neither ever goes to the
  queue as `second_read_unchecked`.
- **P-1c** (`feed-wait.ts`): a kind 0 campaign on gold or an equity is held only while resolving it now would void it
  `StaleFeed` (its sponsored account published at or before the deadline and older than `deadline − max(max_age,
600 s)`), and never inside the 60 s YES-proof window: a touch before the deadline is recorded as YES, a NO at once.
  It waits for the feed's first update after the deadline (a weekend, a US holiday, an early close), read from the
  sponsored account the cycle already reads; no holiday calendar. The wait is bounded at 96 hours [PROP], then the
  program decides and the keeper raises `feed_wait_ended`. The standby's watcher keeps the proof window's YES and then
  leaves such a campaign to the cycle.

## Kind 19, the Cake (Sprint 47, lane qs, and its fix round)

Kind 19 (`CakeAnswer`: over or under, and duels, on today's YES/NO pot) resolves from its Cake, which the keeper fills
(QUESTION-FORMATS-SPEC 1.0.3 section 3.4). The duties run in their own loop (`src/cake-runner.ts`): the cycle kicks a
run after its resolve, contest, settlement, Pyth and pool tasks and goes on at once, one run at a time, so they never
delay a kind 0 YES proof or the Clock duties' plan. A run starts no new Cake or moment after 40 s [PROP].
`KEEPER_CAKE=off` keeps only the 30-day backstop's resolution (no setting is read then).

- **Price records** (`src/cake-moments.ts`, `src/cake-price.ts`): 5 s after a moment, every Cake due there at once:
  one request to Pyth's service for the feeds the keeper does not hold yet, one VAA (posted and verified, closed in a
  `finally` whatever fails after it, at most 2,048 bytes), one posted account per feed shared by every Cake, then each
  Cake's own `cake_record`. The fetched update and the posted accounts are kept, so a retry never asks the service
  again. Tries back off from 1 minute to 30 and span the 24-hour grace; past 60 tries, every 6 hours. A stale proof is
  recorded: the Cake marks it and voids `StaleFeed`. On devnet only the build's recordable feeds are named (indexes 0,
  1, 2, 3, 4, 5, 9, 12, 17). Layouts held to a devnet poster's transactions (`tests/fixtures/cake-tx/`).
- **Pools** (`src/cake-pool-duty.ts`): from E0 − 1 to E1 each pool is read until seen updated in the epoch; the keeper
  runs its permissionless update when nobody has 1,000 slots in, for a pool of at most 16 validators; in E0 and E1 the
  value is recorded once the update ran. Every failed update alerts with the transaction's own error.
- **Resolution**: once the program would decide the Cake, `cake_resolve` and `resolve_campaign` in one transaction.
  Every Cake instruction is the SDK's builder (`buildCakeRecord`, `buildCakeResolve`, `buildCakeRelease`,
  `buildResolveCampaign`, `buildRereadCampaign` with its extra proofs) since Sprint 48 (`src/cake-ix.ts`).
- **Stage 1** (`src/contest.ts`, `src/stage1-proofs.ts`): kind 19 contests go last, each in its own try with a
  back-off; the proofs come from the keeper's posted accounts, then from the Cake's own record transactions (any
  poster's), then a new posting; without every proof the re-read goes with none (stage 2) and the team is told once.
- **The hourly scan** (`src/cake-scan.ts`): only while a kind 19 campaign is in view, or once after a start with bit 19
  on: at most 3 unheld Cakes released a scan, oldest first; the keeper's posted price accounts reclaimed once no open,
  reviewed or contested Cake needs them (none in an hour when a Cake does not decode); its stranded VAAs closed.
- **The standby's second read** (`src/second-check.ts`, since Sprint 48 the SDK's `recheck` arm): a kind 19 campaign
  against its Cake, a match or a mismatch; a signer's void, which nothing read, is final.
- **Alerts**: `cake_grace_ending` (early, ending, spent), `cake_backstop_near`, `cake_feed_unfetchable` (per Cake and
  moment; `config` for a refused setting), `cake_pool_update_failed`. Runbooks in `deploy/vps/runbooks/`.
- **Setting**: `KEEPER_HERMES_API_KEY_FILE` only (a credential file: the bare key or Pyth's `Authorization: Bearer`
  line; never the environment), and `KEEPER_HERMES_URL`, https on `hermes.pyth.network` (the default, the pusher's) or
  `pyth.dourolabs.app`. A refused setting turns the price records off with one alert; the keeper never stops for it.
- **Switching it on**, in this order: install the key file; ship the unit's `LoadCredential=` and
  `KEEPER_HERMES_API_KEY_FILE` lines (the deploy owners'); restart. The runbook `cake-feed-unfetchable.md` has the steps.

**The published record script** (no record button, no relay [FD 2026-11-18]): anyone with their own Pyth service key
records a Cake's due records with `HERMES_API_KEY_FILE=<file> bun services/keeper/scripts/cake-record.ts --campaign
<address> [--keypair <wallet.json>] [--rpc <url>] [--send]`, and `--reclaim` returns the wallet's rent. It simulates
unless `--send`. The key is never printed, and never belongs on a command line: a file, or `read -rs HERMES_API_KEY;
export HERMES_API_KEY` first.

**Checking Hermes' history** (section 19, [AC]; not measured: it needs a key). The keeper keeps what it fetched, but the
published script and a restarted keeper fetch again, so the price grace still rests on the service serving the first
update at or after a day-old moment. With a key, outside the repository, never in argv or history:

    read -rs K; printf 'Authorization: Bearer %s\n' "$K" > "$XDG_RUNTIME_DIR/h"; unset K
    T=$(( $(date +%s) - 90000 ))   # 25 hours ago
    curl -s -H @"$XDG_RUNTIME_DIR/h" \
      "https://hermes.pyth.network/v2/updates/price/$T?ids[]=ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d&parsed=true" \
      | jq '.parsed[0].price.publish_time, .parsed[0].metadata.prev_publish_time, (.binary.data[0] | length)'
    shred -u "$XDG_RUNTIME_DIR/h"

It passes when the answer is 200 with a `publish_time` at or just after `T`, a `prev_publish_time` before `T`, and a
non-empty binary update; repeat at 24, 26 and 48 hours, for each recordable feed. A 404 or an update far from `T` means
the service keeps less: the grace must then shrink, which is the founder's decision.

## The pot (Sprint 50, lane qs)

QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1 and 7.2. The pots' duties run in the Cake runner's loop, after the Cakes'
(`src/cake-runner.ts`), never holding the cycle; the tally, the snapshot, the payments and the close need `KEEPER_SETTLE=on`,
the Cake's records and its resolution do not. `KEEPER_POTS=off` reads no pot.

- **No pot, no read** (`src/pot-chain.ts`): pots are found by one `getProgramAccounts` (their size and tag), only while a
  pot format is on in the config's formats section (a `formatsEnabled` bit past the two of kind 19) or a pot is known,
  at most once an hour, the wait doubling to a day after a failure [PROP]. Each cycle then reads the known pots with
  their Cakes (`["pot_cake", pot]`, derived) in one batched call and forgets a pot whose account is closed. A pot's entries
  are listed (by the entry's pot, offset 4) only when its plan needs them. On a chain with no pot format on and no pot:
  no call at all.
- **Records and resolution**: a pot's Cake is recorded by the same duties as kind 19's (`src/cake-duty.ts`, `cake-ix.ts`
  derives `["pot_cake", owner]` for a pot); its resolution is `cake_resolve` alone, which puts the pot in review.
  F5 (QUESTION-FORMATS-SPEC 1.0.5 section 6.5, `src/cake-rules.ts`): a price question is a level, so its baseline is never
  missing (the program refuses one) and its measure is due at the deadline, never waiting for a baseline; a Clock
  question's baseline is due in epoch E and its measure in E + 1, each with the Clock sysvar as the record's one proof
  account (`src/cake-clock-duty.ts`: one transaction a record, bounded and retried like the other duties), only inside its
  epoch (the program refuses a record outside it), and a baseline nobody recorded in E is resolved as a missed window,
  never recorded late. A counter or a curve (`what` 2 to 4) is still never due and waits for the 30-day limit.
- **R3's deadline Clock record** (Sprint 56; Ronaldo, 2026-12-04; `src/cake-ledger.ts`, `src/cake-ledger-duty.ts`, QUESTION-FORMATS-SPEC 1.0.8
  section 8.3): an R3 Cake (kind 19, ledger subjects; questions 107, 108, 112 and 121) lacks, in order, the deadline's Clock record and the
  poster's post. The keeper makes the first and never the second (the post is the poster's word). `cake_record` `what` 1 takes no account and names
  every subject in one record, inside `[deadline, deadline + counter_grace_secs)` (300 s by default) and once. The window is short, so its cadence
  is its own (fix round): the first try at `deadline + 5 s` (the price records' margin), then every 10 s until the window ends, whatever failed
  (not the Cake duties' 1-minute doubling); a due R3 Cake goes first in the Cake loop, so the run's 40 s budget never starves it; one transaction,
  lane W, simulated first; `cake_grace_ending` (key `<cake>:ledgerclock:ending`) once, when 120 s or less are left and no record is made, not on a
  first failure. With no record by the window's end, or no post by `deadline + price_grace_secs`, the Cake is `MissedWindow` (the SDK's
  `ledgerLapsed`), which the keeper resolves like any lapsed record. **With `KEEPER_CAKE=off` the keeper never records (the duties are the
  backstop only), so every R3 Cake voids `MissedWindow` 300 s after its deadline: leave it on wherever R3 may be used.** It acts only on a Cake
  that exists: idle until R3 is used, and it switches nothing.
- **The plan** (`src/pot-plan.ts`, pure): after the Cake is resolved, `pot_tally` over every join in pages of 20; then
  `pot_finalize` once the question is final (an act wrote `final_at`, the window ended, or a contest lapsed) and every
  join is tallied (a void reads no weight and needs none), or, 30 days after it became final, the backstop as a `Refund`
  with no tally (its joins tallied for their rent after); then, by the pot's own marks, each tallied entry's payment,
  the fee once every entry is settled, the creator's share when one is due (not a house pot's, which Brot's fee
  collects), the opening prize, each added prize (a sponsor's place by its bit, the creator's own the fourth), and the
  close (`pot_close`: `Settled`, every mark set, a share of zero counted settled). A cancelled pot is `Settled` at once
  and takes the same steps. The review's and the contest's acts (confirm, void, contest, the stage 1 re-read) are the
  team's.
- **Bounds per run** (`src/pot-duty.ts`) [PROP]: 20 pots, 6 re-plans of each, 24 steps a round, 30 s; each pot its own
  try with the Cake duties' back-off (1 minute doubling to 30; every 6 hours once 60 tries are spent), each step its own;
  a step with its tries spent raises `pot_step_spent`. A read that fails (a 429 that outlasts the retries) is that pot's
  failed try: it is planned again from the chain next run, never dropped, and no other pot waits for it.
- **USDC** (`src/pot-usdc.ts`): the pot's mint, the token tail of each instruction (the SDK's), every payee's ATA read
  first in one batch: a frozen or given-away account's payout goes to its escrow, its step alone, the escrow kept for
  its release (the settlement's USDC memory, shared); a missing account's payout is held and alerted (`payout_held`),
  never opened by the keeper [FD 2026-10-31], and a step that owes it nothing goes ahead.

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

## Pots, the fix round (Sprint 50)

A pot that only waits (a payout held, a step in its back-off) takes none of a run's 20 places, is walked in rotation and is not read
again until its wait (1 minute doubling to 30) is over or its account moves; a USDC pot's closed, frozen or given-away account
takes the wallet's escrow of the pot (nothing waits for a wallet) and the escrow is released once the account is usable, also after
a restart (the indexer lists it). A discovery that fails is retried, logged and alerted (`pot_read_failed`, runbook
`pot-read-failed.md`), never longer than a quarter of the smallest price grace; a pot is forgotten after two reads that find it gone.
Question 68: from the deadline the keeper records each DBC curve's stamp (`cake_record` `what` 2, `cake-stamp-duty.ts`); the Cake is
decided when every stamp is made or the price grace is over. RPC cost counted by tests: nothing with no pot format on and no pot
known; with a format on and no pot, 24 `getProgramAccounts` a day (the default grace) or 96 (the 3,600 s floor); one held pot, nothing
between its rechecks.

## A race, when, how many and a ranking (Sprint 51, lane qs)

QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.8 to 6.11. Held to lane qp's program (`record_touch.rs`, `book.rs`, `pot_race.rs`,
`pot_when.rs`); the instructions are the SDK's builders (`buildCakeRecord` `"touch"` with `at`, `"crossing"` with no account).

- **A race's touches** (`src/race-rules.ts`, `src/race-duty.ts`; runs in the Cake duties' run): the keeper scans the whole minutes of a
  race in order from its opening, ONE request to Pyth's service per minute for the subjects that still want it, at most 30 minutes a
  Cake a run, a frontier in memory. The first minute whose first update is at or past a target (a percent target by
  cross-multiplication with the recorded baseline) is posted and recorded, one subject a transaction, ties all; the scan stops at it
  (a later minute is `TouchNotEarlier`, never sent). A restart rescans from the opening: that finds a touch the book lacked and
  replaces a later one. A race's records are a percent target's baseline only; the Cake is decidable at its book's close.
  It needs the Pyth service key (`KEEPER_HERMES_API_KEY_FILE`, the same as kind 19's) and a service that still holds the minutes since
  the opening. It reads nothing from the RPC (counted by `race-reads.test.ts`). Alerts `race_scan_behind` (`lagging`: more than
  30 minutes behind with no touch known; `closing`: the book closes within half its hold, 3 hours at most, with more than a run's work
  unscanned; `touch_unrecorded`: three failed tries), runbook `race-scan-behind.md`.
- **F9's crossing** (`src/crossing-rules.ts`, `src/crossing-duty.ts`; planned by the Cake runner after its duties): kind 9's timing
  duty (Sprint 46) on a stand-in subject; armed five minutes ahead, one Clock read for every duty due, `cake_record` `what` 4 in the
  first slot at or past N (or inside epoch N). Nothing is read or armed for a crossing recorded, lapsed or a pot of another format.
  A window that lapsed with its target reached and no record is `crossing_missed` (runbook `crossing-missed.md`).
- **F10 and F11** ride the records of Sprints 47 and 50 (ten price subjects: baselines at the opening, measures at the deadline). The
  house demonstrations on curves (87, 91, 95) are stamped from the deadline by the stamp duty; 87's book then closes at the deadline
  plus an hour.

## Races, F9 and the curves (Sprint 51, lane qs, and its fix round)

QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.8 to 6.11. Nothing here acts on a cluster until the question formats are switched on.

- **A race's scan** (`race-duty.ts`, `race-read.ts`, `race-land.ts`, `race-state.ts`, `race-alerts.ts`, `race-pass.ts`): per open race pot, one
  request a minute to Pyth's service (`/v2/updates/price/{T}`, every blob of the answer, a missing feed asked for alone) from the first
  whole minute at or after the Cake's creation to the first recorded touch (to the deadline when none is). A minute is passed only when
  every wanted subject was read; a minute the service no longer holds is a hole (alerted, probed hourly), never "scanned". The frontier
  moves past a touch only when the chain's own Cake shows it. The races run in their own 15 s pass after the other duties. Catching up:
  120 minutes a run, four requests at a time, while more than 30 are behind (a 7-day race from cold: about 85 runs, a 30-day race about
  360 runs, 6 hours; the first version needed 5.8 and 25 hours).
- **What the deployed keeper needs.** A Pyth service key entitled to EVERY feed of the race (`KEEPER_HERMES_API_KEY_FILE`, the pusher's), with
  history as long as the longest race plus the book's hold (12 hours), or the public history as a second source for the holes. Its
  quota: 1,440 requests a day for each open race in step, plus a restart's catch-up (up to 43,200 requests for a 30-day race, unless
  `KEEPER_RACE_STATE` is set). Without the key the keeper records no touch: `cake_feed_unfetchable` and `race_scan_behind` (`stuck`, then
  `closing` at 6 h, 1 h, 10 min and 1 min before the book closes) say so, and the race is decided by whoever else records, which may
  be a later touch or none: **a race must not be opened on a cluster whose keeper has no key.** No key is used or named in this repository.
- **`KEEPER_RACE_STATE`** (optional, a path the keeper may write, mode 0600): the frontier and the holes of each open race, one atomic write
  a run that changed them, so a restart does not read a race again from its opening. Absent: in memory only. **Who may write it: the keeper's
  own user and nobody else; keep it in the unit's own state directory (systemd `StateDirectory=`), never in a shared one** (the write goes to
  `<path>.tmp` and is renamed over it). It is a HINT, never a fact (delta round, red team D3): the file names the program and the cluster and
  each scan's Cake creation, and a file of another program, cluster or format, or one that does not parse, is ignored with a log line
  (`race-state-ignored`, `race-state-unreadable`); before its first use a loaded frontier is checked against the Cake and discarded, logged
  (`race-state-discarded`), when it lies before the race's first minute, past what the clock and the book allow, or is of another creation of
  the Cake's address, and discarded WITH an alert (`race_scan_behind`, stage `state_discarded`) when it is at or past the deadline with no
  touch on the chain. A doubt is a rescan. A restart inside the hour after a deadline therefore alerts once and reads the race again.
- **The races' alerts** (`race-alerts.ts`, `race-pass.ts` `watchRaces`): every open race pot is checked for its marks EVERY cycle, before the
  duties and apart from the scan pass (red team D2), so a race the pass never reaches is still alerted before its book closes. The keys name
  the book's close (a book that moves says its marks again, D1) and each new range of holes its own episode; a long episode says its alert
  again every 6 hours (`stuck`, `unreadable`) until it ends (D5, D10). Within ten minutes of the close any unread minute is said (a dry-run
  keeper excepted). `book_touch_unread`: another hand's touch is in the book and minutes before it are unread here (holes, a read stuck five
  minutes, or a backlog beyond one run's scan). A 404 is a verdict per feed (D4): a joint 404 asks every feed alone, each readable feed's touch
  is recorded, and the minute is a hole only for the feeds that have no update. Every range of holes is probed on its own hourly schedule.
- **The curves** (`race-stamps.ts`): a race on DBC curves is stamped as each curve graduates: one batched read of the unstamped curves every
  10 minutes while the book is open (144 a day for such a pot, nothing for any other or an idle cluster), the earliest graduated curve
  at or before the book's first stamp is stamped. A third party's stamp of a later curve cannot make the keeper pay the wrong winner.
- **F9's crossing** (`crossing-duty.ts`): armed five minutes ahead and recorded in the first slot at or past N; an epoch's record is the
  program's for the whole epoch; when the armed duty could not (a spent read budget, a restart) the cycle records it itself every run
  until the window ends and alerts after two cycles (`crossing_missed`, stage `unrecorded`).
- **By hand**: `services/keeper/scripts/race-record.ts --pot <pot> --subject <n> --minute <unix>` records one touch with your own key to
  the service (simulates unless `--yes`; the RPC URL from `RPC_URL_FILE` or `RPC_URL`, never argv for a keyed one; only its source is printed); the runbooks `race-scan-behind` and `crossing-missed` say when.
- **Alerts** (`race_scan_behind`, `crossing_missed`; runbooks in `deploy/vps/runbooks/`): see the stages there. Every alert says the pot,
  the unread minutes, the book's close, the review's end and the runbook.

## Races: what Sprint 52 added (lane qs)

- **The standing clock-skew check** (`clock-skew.ts`; alert `clock_skew`, runbook `clock-skew.md`): only while a race pot's book is open, the
  cycle's Clock against this machine's wall clock at that read; the cluster more than 20 s behind for three cycles in a row alerts, once an
  hour while it lasts. It reads nothing new and stops nothing. The cluster's skew against Pyth itself is measured by
  `scripts/clock-skew-sampler.ts` (public RPC, no key, a minute a cycle; `scripts/clock-skew-stats.ts` summarizes it, with the UTC days).
- **A request cap and a 429 back-off for the scans** (`race-cap.ts`): every request of a race's scan to Pyth's service is counted; past
  `KEEPER_RACE_REQUESTS_PER_MIN` (default 60) the scan stops quietly and goes on from its frontier; a 429 pauses every scan 30 s, doubling to
  10 minutes, until the service answers. Only the races' scans: kind 19's records keep their own requests. The key's real quota is not
  measured (it needs a day of the service's rate-limit headers or its dashboard with the pusher running): lower the setting before raising it.
- **`KEEPER_RACE_STATE` and the key in the unit** (`deploy/vps/v5-staging/brot-v5-keeper.service`): `KEEPER_RACE_STATE` in the unit's own state
  directory, and the pusher's key file as a credential (`KEEPER_HERMES_API_KEY_FILE`). The server is Ronaldo's: he installs the unit.
- **A touch that leaves the chain** (`race-rollback.ts`): the keeper remembers the touch minute the chain showed for each subject; a subject
  whose touch is gone, or later, sets the frontier back to the minute before it and says `touch_vanished`.
- **The curves are read at once** when the book's first time (`infoAt`) changed since the last run (`race-stamps.ts`), not at the next
  ten-minute poll: another wallet's stamp closes the book sooner, and a review window under ten minutes would not wait.

## Sprint 52's fix round (lane qs)

- **The guess claim** (`guess-radius.ts`, `cake-resolve.ts`): the radius is computed from the public data by the SDK's one rule, read at `confirmed` (the pot's
  account and its entries, with the cycle's slot as `minContextSlot`), held to the pot's own `entry_count` (a truncated, lagging or empty answer, or an entry that
  does not decode, is a failed read, never a claim, never cached; since Sprint 53 no join is read), kept under the pot AND its `opens_at` and pruned each run. A failed read has its own counter: `claim_unread` after
  three, the claim 0 only after an hour of failed reads (`claim_zero`), never the resolution's tries.
- **What a hostile first claim costs, and the bound.** Anyone may resolve with a wrong radius; the program's passes then go on (since the pair pass every recount carries the keeper's own claim beside the
  program's median: at most `floor(log2(distinct distances)) + 1` passes in all) of one zero-join tally per entry. The keeper lists a pass's entries once a run, sends the passes from the second on at
  most 200 transactions a pot a UTC day (`guess-budget.ts`, `daily_bound`), and says `extra_pass` once a pot a day. The worst cases for 200 and for 20,000
  entries are in `deploy/vps/runbooks/guess-pass.md`; the program-side fix is carried to Sprint 53 (the finding stays OPEN as a residual).
- **The pace** (`pot-pace.ts`): a known pot no longer keeps the 15 s cadence for its life. It is hot only while a step is due or near (an open price pot: two
  minutes before its record's moment; a race, F9, a pool, a curve or a counter: always, as before; polled once a minute since Sprint 53); an in-review pot waits for its review's end; a final or
  settling pot holds the cadence while the last run of the pots sent something. A quiet pot's batch is read every 10 minutes. One guess pot waiting 7 days
  for its deadline: 2,304 reads a day instead of 11,520 (a test walks the day).
- **The race cap** (`race-cap.ts`): a burst of 429s is one pause (30 s, doubling per burst to 10 minutes); every race the cap or the pause holds back is
  alerted `rate_limited` after five minutes; `KEEPER_RACE_REQUESTS_PER_MIN` below 5 is refused at start; the cold catch-up of a 30-day race is 43,200 requests,
  12 hours at the default 60 a minute. The key's quota is still not measured.
- **A race's liveness** (`race-live.ts`): a Pyth race with no touch needs, for every price subject, `cake_record` what 5 with the first update at or after the
  deadline, inside the price grace; the keeper makes them with the price records' own pipeline and does not try `cake_resolve` before they are known. The SDK
  has no builder for it yet (asked of lane qw): the instruction comes from the Codama client.
- **The keeper's unit and Pyth's key**: the unit loads `/etc/brot-markets/v5/pyth-api-key` (the pusher's file); the install creates it EMPTY when absent
  (systemd has no optional `LoadCredential=`), so the keeper starts without the key and the price records and the races' scan stay off with one alert. **With
  the key in that file, installing this unit switches ON what the deployed keeper did not do before: kind 19's price records and the races' scan.**
  A new key: restart the pusher AND the keeper. The launcher cuts the key in a bare file, a `Bearer` line and Pyth's curl example.
- **The BD statement and the rebate** do not count pots (the founders have not ruled): the pots' volume is a separate informational list that feeds no band.

## Sprint 53, part B1: rule CN and the pair pass (lane qs)

- **The claim is the SDK's one function** (`guess-radius.ts`): `rightGuessRadius(entries {guess, amount}, measured, countMin)` with each wallet's `PotEntry.amount`
  and the pot's `guessCountMin` (no join is read: `pot_tally` closes it); which wallets count, and the floor of two, are the function's. No copy of the rule is
  in `services/`.
- **Every `pot_guess_recount` carries the claim** (`guess-recount-claim.ts`, called by `pot-round.ts`): the claim is read once for the pot and kept while its passes
  run or have failed (a pot another wallet resolved with a wrong radius has none from the resolution); a failed read keeps the recount out of the round, says
  `claim_unread` after three (key `<Cake>:claim_unread:recount`) and after an hour sends the claim 0 (`claim_zero`). The builder is never asked for a recount without
  its radius.
- **The bound on the passes** is the program's: `floor(log2(distinct distances)) + 1` in all (`passBound`, from the SDK's `guessPassBound`; 21 on 2^20 points, 6 on
  question 79's grid read on a grid point), whatever the claims. With the keeper's claim in every recount a hostile first claim costs ONE more pass.
- **The indexer** names the confirmed radius from the last count's second radius when its counts are the ones that confirm (`indexer/src/guess-confirmed.ts`).

## Sprint 53's fix round: the keeper's day in calls (lane qs; decision D27)

- **One budget of RPC calls a UTC day for the whole keeper** (`call-budget.ts`; `KEEPER_DAILY_CALLS`, default 12,000 [PROP: the number is the founders'], a whole number from 1,000 to
  1,000,000): counted at the transport (since Sprint 54 outside house mode the six lane clients of `day-wire.ts` each feed it, so it still equals the day's `used`; in house mode and with `KEEPER_DAY=off`, where `rpcFor` counts the methods) (every read, simulation, send, status check and rebroadcast, answered or not). The free plan's 13,600 is for EVERY
  service on the key, so the budget is 1,600 under it. Pot work that can wait is held once `used` plus the idle cost of the rest of the day (4,000 with `KEEPER_PACE=on`, 8,000 with it off:
  the highest counted idle days, rounded up) reaches the limit: a guess pot's counting passes, the first included (`guess-budget.ts` `heldByCalls`, `pot-round.ts`), until the next UTC
  midnight, with one `guess_pass` alert `calls_spent` a day; open pots stop holding the cycle at 15 s (`calm`, `pot-pace.ts`). **Never held:** a confirmed pot's `pot_finalize`, the last count
  (at most 24 entries left), the payments, the campaigns' duties, an open pot's records and resolution, the last day before a pot's backstop. A transaction that does not land is 12 sends of 3 calls
  (`send.ts` `MAX_SENDS`), not 61 to 97.
- **The pace reads the records' own back-offs** (`pot-waiting.ts`): an open pot whose every due record is in its own back-off (`price:`, `stamprec:`, `clockrec:`, `poolrec:`), or can never
  be tried (no service key, KEEPER_CAKE=off, a feed the devnet build does not record), waits for the earliest retry or the window's end instead of holding the cycle at 15 s for the
  whole price grace (11,904 to 11,908 calls a day for one pot). A curve pot in which a curve did not graduate (by design the case of question 68) costs the idle day plus about 50 tries.
- **The counted days** are in `tests/day-walk*.test.ts`, asserted: the days that send, the budget armed on the transport. See the session log for the table.
- **The rate of a pass** is what the keeper sends (`passSends`: rounds of 24 steps cut into chunks of 10; a USDC transaction holds 6), and the runbook's thresholds are `maxEntries` of it
  (2,396, 3,682 and 7,992 entries in SOL on the widest grid, on 10,001 points and on 101 points at 200 a day; 1,436, 2,208 and 4,796 in USDC).
- **The grid** is `guessMin`, `guessMax` and `guessStep` of the Cake (`targets` is F8's and is zero on a guess Cake), so `passBound` is the program's on every real pot.
- **The claim**: its unread hour is the recount's own, survives a cycle that did not list the pot and (with `KEEPER_RACE_STATE`) a restart (`claim-unread.ts`); the claim a failed pass
  carried is read again (`guess-recount-claim.ts`); a zero measure claims 0 unread only for a price.
- **The scripts** (`scripts/`) print no RPC URL, host or key, whatever fails (`redact-errors.ts`): one line, the error's name and message with every URL cut. `guess-count.ts` takes `--radius`.

## Sprint 54: the keeper's day, stage 1 (lane qs; its fix round)

- **What it is.** One transport and six RPC clients, one per lane (F the floor, W a send with a window, N a send due now with none, D duties with a date, P campaign payouts, Q the
  queue): `day-wire.ts` counts every call into its lane before it leaves, and into Sprint 53's budget too. The count, its lanes, the floor's rate `r` and the roll at UTC midnight
  (`call-day.ts`, `day-roll.ts`) are kept in one small file across a restart (`day-file.ts`). In stage 1 **it counts and tells and shuts nothing**: no sender behaves differently
  (every pinned walked day in `tests/day-walk*.test.ts` costs the calls it cost before), and `call-budget.ts` is still the only gate.
- **Settings** (`day-config.ts`): `KEEPER_DAY_CALLS`, the allowance (a whole number from `300 + 1,500 + KEEPER_SETTLE_BATCH + 57`, which is 1,867 at the default batch of 10 and 1,869 at
  12, to 1,000,000; unset or mistyped the keeper still starts, warns once and the day says `no_allowance`); `KEEPER_DAY_STATE`, the file (default `<KEEPER_RACE_STATE>.day`, so with the race
  state set a file is written even with nothing else set); `KEEPER_DAY=off`, no day at all (one client, no file). Keep `KEEPER_DAILY_CALLS` until stage 2: it still gates.
- **Where it tells**: `GET /healthz` (`day`: used, allowance, `T`, the six lanes, the floor, the reserves, the words) and the `rpc-minute` line (`dayStatus`; there `day` is still Sprint 53's count).
  The words (`no_allowance`, `no_state`, `state_lost`, `state_stale`, `state_unwritable`, `no_roll`, `boots`) are only words.
- **The day's calls inside the cycle and the loop are guarded** (`day-guard.ts`): a throw is logged once as `day-error` and the cycle goes on. The loop counts a cycle's F calls in a total no roll
  zeroes (`fCalls`), and a day file with a negative or out-of-reason value is `state_lost`.
- **Deploy**: `deploy/vps/runbooks/keeper-day.md` (the v5 keeper's file is `/etc/brot-markets/v5/keeper.env`). Stage 2 (senders, breakers, the pace, the grant) is not built.
