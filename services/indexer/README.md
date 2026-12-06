# services/indexer — the indexer (Sprint 08, slices 1 to 3; schema 3 for v5, Sprint 31; schema 4, Sprint 33; schema 5, Sprint 37)

A copy of what the program did, in one SQLite file the indexer can rebuild from the chain (TP §4, Appendix B; proposal
§2.7), plus one evidence table that it cannot rebuild (`feed_history`). It reads only the chain and stores nothing about
a visitor. It serves five read routes over the file (and one for the read API alone), ranks the home page, computes the
points and the KPIs, writes the partner report, and raises one alert. Nothing it stores decides money (K-05).

## Schema 3 and 4: the v5 program (Sprints 31 and 33)

The v5 program has a new id (`6RQ6…oEqt`, from the SDK), so its indexer starts a **fresh file**: a file carries its
schema version (`PRAGMA user_version` 3) and, in `meta`, the program id it was built from; a schema-2 file or one built
from another program is refused ("rebuild the file", "start a new file"), never migrated. Since Sprint 32, `meta` also
records the genesis hash of the RPC the file is built from, at the indexer's first start and at a rebuild, and a file
another cluster built is refused: the program has one id on every cluster, so only this tells a devnet file from a
mainnet one; the ledger's statements carry it to the payout pipeline, which refuses another cluster's. Schema 4 (Sprint
33, a fresh file) splits a settled prize's return into the pot part and Brot's part (`sponsor_brot_returned` on the
campaign, `brot_returned` on the prize). What schema 3 adds (V5-PROGRAM-SPEC 1.0 §3, §6, §9.5), every row rebuildable
from the chain:

- **Every v5 event** (discriminators 23 to 30) is stored and revived through the SDK's table. An event that belongs to a
  record rather than a campaign names it in `events.subject`: a `CreditsSet` or `CreditsClosed` its creator, a voucher's
  three events the voucher.
- **`campaigns`** gains the opening's terms (origin, tier, currency, the review window and contest stages, the Turbo and
  sponsor rates, the seeder window, the credit, the question) and the totals its events carry (the sponsor prizes' pot and
  Brot's parts and what was returned, seeders, Turbo and voucher principal by side, the late totals, finalize's Turbo
  snapshot, the Turbo paid out, the voucher principal sent to the fee vault, `FeeCollected`'s parts, a creator's cancel).
  A `CampaignCancelled` makes the row Settled, Void for `CreatorCancelled`, refunded.
- **`entries`**, one per join (`EntryAdded` and `VoucherUsed`), with the program's flags (TURBO, SEEDER, VOUCHER,
  PRICE_MISSING), the Turbo, the USD value and its price time, and who joined: the creator's own wallet (`is_creator`), a
  sponsor of this campaign (`is_sponsor`: a wallet that added a prize to it, the creator's own prize aside, or made a
  sealed entry in it; spec §5.5 [FD 2026-10-24]), a house key (`is_house`: a team key or the house opener at that join,
  from the last `ConfigChanged` before it; an interpretation, listed in the sprint's open questions), and whether the
  join was late (only on a YES price result, at or after the proof's publish time, read from the block time).
- **`settlements`** gains the sponsor's returned prize and a co-creator's part (V1), keyed by role, and each baker's
  Turbo and voucher principal.
- **`sponsor_prizes`** (one per added prize), **`credits`** (each creator's credits after its last grant or close),
  **`vouchers`** (one generation per load: loaded, spent or reclaimed).
- **`crumbs_inputs`**, the Crumbs inputs (spec §5.8, §9.3): per baker and opening finalized as a Split, the on-time losing
  lamports it paid itself and their `usd_micros` as the program recorded them; late, seeder and voucher-funded joins
  summed apart; the joins with PRICE_MISSING counted apart, for the ledger service's price ledger to value
  (`services/ledger`). A baker whose late joins, read from block times, differ from the program's `LateTallied` totals
  is held with the reason. No route serves these rows, and no Crumbs balance lives here: a balance is shown to its owner
  only (Sprint 32, in the ledger service). A house demonstration's opening (a kind 19 Cake flagged so, section 7.9 of
  QUESTION-FORMATS-SPEC) has no row, no point and no shared win (Sprint 47, `src/cake-events.ts`, `src/cakes.ts`).
- **The Cake's events** (45, 46, 50, 51; Sprint 47) are stored in `events` with no campaign, under their Cake
  (`events.subject`), so their `seq`, the Cake's own, never enters a campaign's; no table of their own. Since Sprint
  48, a `CakeCreated`'s creating `cake_create` (its base58 data) is kept in `cake_contents`, keyed by the event's
  signature and instruction (`src/cake-content.ts`): additive, as `skipped_events`, so no rebuild; the Cake route
  serves what it names only when it rebuilds the event's content hash.
- **Kind 19's names on list items** (Sprint 49, `src/api/cake-names.ts`): each item of `/api/v1/closed-campaigns` (and
  so a shared win's `campaign`), of `/api/v1/wallets/:address/entries` and of `/api/v1/openings` carries `cake`, the
  naming part of the Cake route under the same names (`format`, `deadline_at`, `subjects` with `source`, `field`, `key`
  and `group`, `order_desc`, `line`, `epochs`), so a card or a row is named without a second request. `null` on every
  other kind and when the opening's `CakeCreated` is not found; the content's parts (`group`, `order_desc`, `line`,
  `epochs`) only when the kept `cake_create` rebuilds the event's content hash. A wallet's row carries `house_demo`
  too (`true`, `false`, or `null` when the indexer cannot tell). Additive; only kind 19 rows are read for it.

The public routes add each entry's v5 flags and the new settlement roles, never a USD value. `GET
/api/v1/openings?closed=&limit=&offset=` (1 to 1,000, 500 by default) lists each opening with the team label decided at
its `CampaignOpened` (team-at.ts); the read API reads it to label its campaigns and does not forward it.

Since 2026-11-12, `GET /api/v1/closed-campaigns?campaign=&opening=&limit=&offset=` (1 to 100, 100 by default; `api/closed.ts`;
each item's `settle_mode` since 2026-11-13)
lists the openings whose account `close_campaign` deleted, paid or void, newest close first (the `CampaignClosed`
event's slot), each with what a card and a page need once the chain holds nothing: the sentence's terms, the result,
the pot by side, the bakers that entered, what the settlements paid and the dates. The target feed's price exponent is
not a column (`opening_price_exponent` is the payment price's); the route reads it from the opening's `CampaignOpened`
row in `events.data`, so it needs no schema change and no rebuild. The read API forwards it. Since Sprint 48 each item
carries `house_demo`: true only for a kind 19 house demonstration (its Cake's flag), so the site keeps one off its win
surfaces; the shared-win route (`/api/v1/wins/:key`) embeds one such item as its `campaign`, where it is always false
(a demonstration's shared win is a 404).

## Schema 5: USDC (Sprint 37, behind the switch)

The USDC switch is off in every build that ships; these rows exist only for a campaign or voucher in USDC. Schema 5
refuses a schema-4 file: **rebuild the file** (`src/rebuild.ts`) when this version is deployed. `PayoutReserved` (40),
`TokenFeesSwept` (41) and `EscrowReleased` (42) are stored and revived through the SDK's decoder like every event, and
`token-moves.ts` reads each transaction's own token transfers, since the payout events name no destination:

- `token_payouts`: one row per USDC payout part (keyed as its event plus the role), with where it went: the recipient's
  ATA, its escrow `["escrow", source, recipient, mint]` (each matched by address to the `TransferChecked` the program
  made inside that instruction), or `reserved` (a `PayoutReserved`, nothing moved);
- `escrow_releases`: one per `EscrowReleased`; an escrow still owes the units moved into it since its last release;
- `voucher_tokens`, and `vouchers.currency` and `mint`: a voucher loaded in USDC, by the transfer into its token vault.

Routes: `/api/v1/campaigns/:address/payouts?opening=&limit=&offset=` (an opening's token payouts and its `currency`),
`/api/v1/wallets/:address/escrows?limit=&offset=` (forwarded by the read API) and `/api/v1/escrows?limit=&offset=`
(every escrow still owed, for the keeper's releases; not forwarded). A campaign's `/activity` now names its
`currency` (`Sol` or `Usdc`: the unit of its amounts), and a USDC settlement item its `destination` and
`token_account`; the wallet route stays Sprint 08's, unchanged. Amounts there are token units (6 decimals), never
lamports.

Since the fix round: a payout's destination comes only from a transfer this program made from the payout source's
token vault, inside its instruction, before its event (a wrapping program's transfers are ignored); an entry's part
includes its Turbo; a payout keeps one `reserved` row, the latest, gone once it lands. **Every lamport total counts SOL
only** [FD 2026-10-31, Ronaldo; to review with the partners]: the admin metrics and panel, the series, the rankings,
pending fees, the KPIs, the partners' totals and the referral's joins leave a USDC campaign out, and list it apart
(`usdc` in the admin metrics and the KPIs, `volume_usdc` in a partner's totals) once one exists. The ledger's BD
statement holds a USDC campaign apart, in no volume and no commission (`USDC_HELD`).

## The question expansion (Sprint 46, lane qs)

QUESTION-FORMATS-SPEC 1.0.2 sections 7.6, 7.10, 9, 15 and 18. The schema stays at 5: the one new table,
`skipped_events`, is additive, created at the first writable open of an existing file [PROP], so the release needs no
rebuild.

- **Unknown events** (`src/ingest-write.ts`, the reader in `services/keeper/src/unknown-events.ts`): every event the SDK
  decodes is stored, on either cluster (Sprint 57's A4, "services first": the SDK's read list is the union of both
  builds', so a mainnet indexer reads the question expansion's events before the program is upgraded; `INDEXER_CLUSTER`,
  through the SDK's `clusterFromName`, devnet unless set, `local` the devnet build, still names the build, whose feed list
  and offer list apply, and a mistyped name stops the start). An event the build's own list lacks, which only a mainnet
  indexer can meet, is stored and raises one `event_ahead_of_build` notice per discriminator. Any event the SDK does not
  decode (a discriminator it does not list, a size it does not know) is skipped, recorded in `skipped_events` (where,
  its discriminator and size, and the campaign and `seq` it names at the place every campaign event opens with),
  counted in the refresh line (`unknown`) and alerted (`unknown_event`, below), and the ingest goes on. A hole in a
  campaign's `seq`s that a recorded skipped event fills is explained, not a gap, and never listed again; any other gap
  whose listing queued nothing is listed again on a back-off, 15 s doubling to 6 hours [PROP] (`src/gaps.ts`). At its
  first refresh, the indexer reads again every signature whose skipped events it now reads (a release that
  knows them, or a row an older release left as `not-on-cluster`, a reason no release since Sprint 57 produces), so no
  rebuild is needed. **A start check** (`src/cluster.ts`, Sprint 57): the RPC's genesis hash must be the cluster
  `INDEXER_CLUSTER` names (the keeper's table and error; unset is devnet; `local` accepts a local validator or a Surfpool
  fork and refuses both real clusters), checked before the file is stamped; a mismatch stops the start naming the
  variable and never the URL. The rebuild command makes the same check.
- **Undecodable events** (`src/parking.ts`): a known event whose enum value no variant names never stops the indexer.
  Its signature is parked and nothing of it is written; only the campaigns it touches freeze (`frozen` in the refresh
  line; such a campaign reads as a gap, so its bakers' statements are held), a later signature that touches one waits
  behind it, every other campaign keeps ingesting, and `undecodable_event` is raised once. The parked signature is read
  again after 1 minute, doubling to 6 hours [PROP]; once it decodes, the campaign thaws and the signatures behind it
  are written in order, in the same refresh. A restart keeps the campaign frozen from the file.
- **P-1's byte against the chain** (`src/p1-check.ts`): the live read of each refresh already holds every live
  campaign's byte 765; one that differs from the rebuilt byte raises `void_class_mismatch`. No RPC call.
- **Decoding:** both sizes of `ConfigChanged` (the formats section's and the mainnet build's), campaigns of kinds 9 and
  10, `VoidReason` 9 `ExponentChanged`, all by name.
- **P-1** (`src/void-class.ts`): a void's class in the admin panel's pending fees and in the KPIs is the SDK's
  `campaignVoidClass` with P-1's byte as the opening copied it, rebuilt from the last `ConfigChanged` before its
  `CampaignOpened` (the formats section's `price_failure_house`, for kinds 0 and 8), read on every cluster since
  Sprint 57 (the SDK's read mode, so a mainnet upgrade finds it applied; today's mainnet program writes no formats
  section, so its openings rebuild as 0 and every class is as before) (the admin route and the KPI export read it too). The KPIs' house failures now also count `PoolTooQuiet` and
  `ExponentChanged`, which the file's own two-reason set left out: a reporting change, the program's rule
  (`math/void.rs`). A stored kind or reason no variant names is left out of the pending fees and logged
  (`admin-pending-refused`), never swallowed.
- **No measured value on a void:** no route serves a campaign's `observed` value (a kind 9 tie carries the Clock's slot
  there); `tests/questions-decode.test.ts` holds it.
- **Crumbs on the net loss** (`src/crumbs-net.ts`, Q-17 [FD 2026-11-16, applied]): from `INDEXER_CRUMBS_NET_FROM`
  (Unix seconds, unset by default [PROP]), a question resolved at or after it caps each baker's count (today's: its
  on-time own losing joins) at its net loss: what it put in of its own (every stake on either side, seeder and late
  joins included, a voucher-funded stake not, and all its Turbo) minus everything it received (its `EntrySettled`: the
  payout, the winning seeder and voucher-funded joins' included, the late refunds and the Turbo). A wallet that made
  money keeps a row of zero; a baker who may have received something waits for its settlement; a row the cap cuts that
  holds an unpriced join is held. Unset, and before it, every row is today's, byte for byte. The cutoff is pinned to the
  file at the first start that sets it (`src/db/cutoff.ts`): a start or a rebuild whose environment names another, or
  none, is refused, and a first cutoff at or before the newest stored resolution is refused too. Choosing it is
  Ronaldo's, at the release. The ranking point (one per question, only when every entry won) is today's rule.

## The pot (Sprint 50, lane qs)

QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.9 and 9. A pot has no `campaigns` row and its Cake no `cake_create`, so it
has tables and routes of its own, all additive (a schema-5 file gains them at its first writable open; no rebuild).

- **Stored under the pot** (`src/pot-events.ts`): events 47 to 49 and 52 to 64, and the `CakeRecorded` and
  `CakeResolved` of the pot's Cake (`["pot_cake", owner]`, derived by the writer, never searched), share the pot's `seq`
  and are one record, `events.subject` = the pot (`campaign` null), so the pot and its Cake are one gap check
  (`src/gaps.ts`, split at each `PotOpened`: a closed pot's address is opened again). An unknown pot event is skipped and
  alerted as any other; an undecodable one freezes its pot (its address is the conventional campaign at bytes 2 to 34);
  a mainnet-configured indexer reads them all ahead of the program (Sprint 57, A4), raising `event_ahead_of_build` once.
- **A held payout is the pot's** (`src/pot-reserved.ts`): a `PayoutReserved` names the pot in its `campaign` field and takes
  the pot's next `seq`, so it is stored under the pot (`campaign` null, `events.subject` the pot) once a `PotOpened` is
  stored for the address or comes in the same transaction, and a reserve stored before its pot's opening is adopted when
  the opening is written. Left under a campaign, it would make the pot look like a campaign with no opening, for good.
- **The question's names** (`src/pot-content.ts`, `src/pot-names.ts`): the ingest keeps the top-level `pot_open` or
  `house_pot_open` beside its `PotOpened` (`pot_contents`); the names, the subjects' keys and F5's bounds are served
  only when the SDK's `potContentHash` over those bytes (a subject that reads an account takes it from the window of
  accounts after the listed slots whose hash is the event's) equals the event's. Otherwise `names` is `null`.
- **Projections** (`src/project-pot.ts`, folded by `src/pot-fold.ts`): `pots` (one row an opening, its summary, its
  names and its detail) and `pot_entries` (one row a wallet and answer), rewritten whole each time a pot's event lands.
  The phase is read from the acts (open, in review, contested, final, settling, closed); a lapse leaves no event, so a
  lapsed review reads `in_review` until the pot is finalized.
- **Routes** (`src/api/pot-routes.ts`, shapes in `src/api/pot-shapes.ts` and `pot-shapes-detail.ts`; the read API
  forwards each): `/api/v1/pots` (the open list, the closed list, "answered recently" its first page),
  `/api/v1/pots/:address?opening=`, `/api/v1/wallets/:address/pot-entries` and `/api/v1/pot-wins/:key`. Every answer in
  the question's own order, empty ones included, never sorted by money. No route serves a Crumb, a USD value or a
  measured value; a house demonstration is no shared win.
- **House demonstrations**: a house pot is a demonstration only when its kept `house_pot_open` names an operator key
  (`house_demo` true); `false` on a paid or credit pot, and `null` when no opening is kept: "maybe", which earns nothing.
  No pot is in a KPI, the partner report, the admin metrics or the ledger's counted volume (their tables hold none).
- **Crumbs** (`src/crumbs-pot.ts`, Q-17): per wallet per pot, every entry on every answer summed, its own money put in
  (a voucher-funded stake is not) minus everything it received, at each join's USD rate, into `crumbs_inputs` under the
  pot's address (`losing_side` "Net"); held while an entry is unsettled or a join was not priced; none for a house
  demonstration, a one-sided pot or a void; a `NobodyRight` pot's loss counts [PROP].
- **The ranking point** (`src/pot-points.ts`): one a pot, only when every one of the wallet's entries is on a winning
  answer of a `Split`; from the events alone, so the `points` table and the read API's leaderboard (`withPotPoints`) agree.

## What it does

- **Lists** the program's signatures at `finalized`, newest first, back to its checkpoint (the newest signature listed),
  and keeps each with its place in the chain (`ord`). A failed transaction is kept as done and never read.
- **Wakes** every `INDEXER_POLL_MS`, or sooner when `logsSubscribe` (the program only, at `finalized`) says a new
  transaction is there: a hint only, nothing from it is read or stored, and the ingest still lists and reads at
  `finalized`. Hints coalesce; two refreshes are at least 2 s apart. A quiet subscription is renewed every 5 minutes,
  since Kit 8.4 never reports a socket the node closed cleanly; a failed one is retried after 1 s to 60 s.
- **Reads** the pending ones oldest first (`getTransaction`, JSON, version 0) and decodes their events with the SDK's
  `decodeTransactionEvents`, under its four decoder rules, address lookup tables included.
- **Writes** each signature in one SQLite transaction: its events (`INSERT OR IGNORE` on the signature, the top-level
  index and the inner index), the projections of every campaign it touches, and the signature's own state.
- **Waits** when the node answers null for a transaction, so the chain's order holds; after five such answers it skips
  it and counts it. A call that fails (a timeout, a 429, a node down) only stops the refresh: an outage never costs a
  try. A campaign whose `seq` has a gap gets its own signatures listed and read again, once per refresh until it
  closes.
- **Derives**, from one live read after each refresh (the campaign accounts and the chain's clock): the **points**, by
  the SDK's rule (`pointsTable`, the founder's answer 3a), the same inputs `/api/v1/leaderboard` uses; and the
  **ranking** (`campaigns.rank`, `campaigns.listed`): a partner campaign of `content/partners.json` first during its
  highlight (at most 72 hours, and only when a team key opened it, P-3), then two-sided, one-sided and empty
  campaigns, more entries first, then the sooner entries close; no entry 24 hours after opening unlists a campaign
  from the home page (it keeps a rank after the listed ones). The prize, the opening payment, every amount and the
  creator's own entries never move a campaign (X1.9). A closed campaign has no rank.
- **Records** `feed_history`: every new publish time of the sponsored Pyth account of each feed with a price campaign
  whose result is not final, read at `finalized` every `INDEXER_FEED_POLL_MS` and checked by the SDK. 15 s sees every
  devnet update (62 to 64 s apart); mainnet updates every 5 to 11 s, so Sprint 18 sizes the read.
- **Alerts** on the journal (below).

## Read routes

On `INDEXER_API_HOST:INDEXER_API_PORT` (loopback only, port 4201; TP §3.5), all GET, each answer shaped by its schema in
`@brot/sdk/schemas` (`indexer.ts`) and carrying `as_of_slot` (the last slot read in full) and `chain_time`:

| Route                                                | Returns                                                                                      |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `/api/v1/campaigns/:address/activity?limit=&before=` | Every entry, settlement and other event of one opening, in its `seq` order, a page at a time |
| `/api/v1/campaigns/:address/chance?limit=&before=`   | The YES/NO split after each entry, in basis points, a page at a time                         |
| `/api/v1/activity?limit=`                            | The newest entries across campaigns (20, or 1 to 100)                                        |
| `/api/v1/wallets/:address/entries?limit=&before=`    | One wallet's entries, one row per opening, with what reached it as a baker, a page at a time; since Sprint 49 each row's `cake` and `house_demo` |
| `/api/v1/ranking?listed=&limit=&offset=`             | The live openings in the home page's order: address, opening, id, rank, listed               |
| `/api/v1/campaigns/:address/cake?opening=`           | Sprint 47: a kind 19 opening's Cake, its records with their derived marks, and its result; since Sprint 48 each subject's `group`, `order_desc`, F2's `line` with its unit and a pool question's `epochs` |

A campaign route takes the latest opening at the address unless `?opening=` names one. The three paged lists answer at
most `limit` items (100 by default, 1 to 500; the largest wallet page, 500 rows of ten-subject kind 19 Cakes, is about
0.8 MB against the read API's 1 MB cap, which `tests/cake-wallet-size.test.ts` holds), the newest first: a campaign's by
its `seq` (the order the program wrote them, so items of one slot never tie), each page oldest first; a wallet's
newest first by its first entry in each opening (`<slot>:<signature>:<instruction>:<inner>`). Each answer carries
`next_before`, the `?before=` of the page before it, or null on the last page. An unknown query parameter, a bad
address, a bad number or a malformed cursor answers 400; an unknown campaign or opening 404; errors are `{ error: { code, message } }`,
never cached and never a stack trace. `/healthz` answers the server's own check: freshness, the last refresh's time
and error name, the wake-up's state, the feeds' and the partners file's error names. The public reaches these routes
through the read API, which forwards them to this port (`services/api`, `API_INDEXER_URL`; the founder's routing answer
(a), 2026-10-13); the indexer's own port stays on loopback.

## The team's exports (no public route)

```bash
bun services/indexer/src/export.ts kpis /var/lib/brot-indexer/indexer.sqlite              # JSON on stdout
bun services/indexer/src/export.ts partners /var/lib/brot-indexer/indexer.sqlite <out dir> # one .txt per campaign
bun services/indexer/src/snapshot.ts /var/lib/brot-indexer/indexer.sqlite <new file>       # the nightly hook
```

Each opens the file read-only, beside the running ingest. **The KPIs** (no address in them): openings by team and by
other wallets; paid openings per UTC month (the N of P2 §5.2); for all campaigns and for those of other wallets, how
many are two-sided, one-sided or empty, how they ended, their volume and its share; the one-sided share; the 30-day
return (another campaign within 30 days of a wallet's first entry; young wallets counted apart); campaigns resolved
without error (never contested, not voided for a house failure); each partner's volume and wallets. "On time" needs a
rule per kind and is not computed. **The partner report** (L-24, 4a): per partner campaign, its result, entries and
distinct wallets per side, SOL per side and whether it ended one-sided, never an address. **The snapshot** is a new
file made by `VACUUM INTO`, with `feed_history`; the nightly timer and the copy to VM 2 are not written yet.

## Alerts

One JSON line on the journal per alert, in the keeper's shape (`event: "alert"`, `kind`, `key`, `transports:
"journal"`), until the email provider is decided (D4).

**`creator_own_entry`: entrada da própria carteira do criador.** _O que significa:_ quem abriu a campanha entrou nela,
e o resultado dela pode ser controlado por quem abriu (queima, trava, stake ou graduação de curva; nunca preço),
enquanto o resultado não é final. O site já mostra o aviso nessas campanhas (BR-26) e a carteira dele não pontua (3a).
_Quem age:_ o CTO, ou o revisor do dia. _Como:_ abra a campanha pelo endereço (`campaign`) e a transação
(`signature`); veja o tamanho da entrada (`lamports`) e o lado (`side`) contra o pote. Se a entrada indica que o
criador vai mexer na conta medida para ganhar, registre e acompanhe a resolução na janela de revisão; anular é
decisão do time pelas regras da janela (TP §3.4.7), nunca automática. _Prazo:_ olhar no mesmo dia; antes do fim da
janela de revisão, se a campanha já estiver em revisão.

**`switch_changed`: a switch of the config was flipped** (Sprint 37, lane s37c; `src/switch-alerts.ts`). _What it
means:_ a `ConfigChanged`, whatever change it names, moved at least one bit of `features_enabled` or `kinds_enabled`
against the config the previous config event left (`ConfigInitialized` seeds the first). The line names
`features_on`, `features_off`, `kinds_on` and `kinds_off` by name, both masks before and after, the `signature`, the
`slot`, and `runbooks`: the runbook of every switch that moved (`deploy/vps/runbooks/switch-*.md`). A change that
moves no bit raises nothing. _Who acts, how, by when:_ the runbook it names, "When the alert fires": a flip nobody
planned is an incident within the hour.

**`voucher_reclaimed_off`: a voucher went back to its loader while VOUCHER was off** (Sprint 37 lane s37c's fix round;
`src/voucher-alerts.ts`). Its baker could not spend it, and the Crumbs it paid are not refunded. The line names the
`voucher`, its `amount`, the `signature` and the `slot`, never the baker. _Who acts, how, by when:_
`deploy/vps/runbooks/voucher-reclaimed-off.md`.

Both config alerts judge only events the file did not hold when the indexer started; on a new or rebuilt file, only
events at most 15 minutes older than the start (`src/config-watch.ts`), so a rebuild raises no past flip again.

**`unknown_event`: an event the SDK does not decode was skipped** (Sprint 46, lane qs; `src/ingest.ts`).
The line names the `cluster`, the event's `discriminator`, its size in `bytes`, `why` (`not-decoded`; `not-on-cluster`
is no longer produced since Sprint 57, older files only hold such rows) and where the first one was seen; one line per kind
of it in each 15-minute window. _Who acts, how, by when:_ `deploy/vps/runbooks/unknown-event.md` (the keeper and the read
API raise it too).

**`event_ahead_of_build`: an event was read and stored that the indexer's build lacks** (Sprint 57's fix round; `src/ingest.ts`,
`src/main.ts`). Only a mainnet-configured indexer can raise it (the question expansion's events, 45 and up). The line names
the `cluster`, the `discriminator`, `event_name` and the first `signature`; one line per discriminator in each 15-minute
window. Nothing was skipped. _Who acts, how, by when:_ `deploy/vps/runbooks/event-ahead-of-build.md`.

**`undecodable_event`: a known event did not decode** (Sprint 46's fix round; `src/parking.ts`). The same fields, `why`
`undecodable`, and the campaign and `seq` it names; its signature is parked and its campaigns frozen. _Who acts, how, by
when:_ `deploy/vps/runbooks/undecodable-event.md`.

**`void_class_mismatch`: a live campaign's P-1 byte differs from the rebuilt one** (Sprint 46's fix round;
`src/p1-check.ts`). The key is the campaign; the line names the `opening`, the `live` byte and the `rebuilt` one. _Who
acts, how, by when:_ `deploy/vps/runbooks/void-class-mismatch.md`.

**`cake_unreadable`: a kind 19 opening's stored `CakeCreated` does not decode** (Sprint 49's fix round;
`src/api/cake-names.ts`). Its item on the openings, a wallet's rows, the closed list and the shared win says `cake:
null` and `house_demo: null` and every page still answers. The key is `<campaign>:<opening>`; the line names the
`campaign`, the `opening`, the `cake` account and the error's `error` name, never a message or the stored bytes. One
line per opening for as long as the process runs. _Who acts, how, by when:_ `deploy/vps/runbooks/cake-unreadable.md`.

## Tables

| Table              | Holds                                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `signatures`       | Every listed signature: slot, place in the chain, failed or not, `pending`, `done` or `skipped`                                           |
| `events`           | Every event: key, slot, place, block time, name, campaign, opening, `seq`, JSON payload and its own bytes                                 |
| `campaigns`        | One row per opening of a campaign address: terms, status, pools, times, and the ranking's `rank` and `listed`                             |
| `entries`          | Every `EntryAdded`, with the creator's own wallet flagged (`is_creator`) and both pools after it                                          |
| `settlements`      | Every payout that reached a wallet: a baker's, the creator's share, the prize back to whoever opened                                      |
| `points`           | Devnet points per wallet, with the campaigns entered and decided                                                                          |
| `checkpoints`      | The newest signature listed for the program                                                                                               |
| `feed_history`     | Evidence (A-4), not rebuildable: each publish time of each watched sponsored feed                                                         |
| `referrals`        | One row per `ReferralLinked`: the link, its status against the referee's first entry, the window, the rebate, what it earned its referrer |
| `referral_entries` | One row per opening an active referee entered: the basis of its winning entry, checked against the snapshot, and its state                |
| `tx_positions`     | A transaction's index in its block, read only for a slot where a referee's link and first entry share a slot                              |
| `skipped_events`   | Sprint 46: each event skipped (unknown, or undecodable with the campaigns it froze), where it sits and what it names; additive, no rebuild |

A file carries its schema version in `PRAGMA user_version`; a file of another version is refused, never migrated:
rebuild it. **Points and the faucet:** many wallets can inflate the ranking, and the brake is the devnet faucet. Read
on 2026-10-13 at https://faucet.solana.com: "Maximum of 2 requests every 8 hours", and a GitHub sign-in "to unlock a
higher airdrop limit"; the page gives no amount per request, and solana.com's faucet guide gives no number.

## Referral (Sprint 14)

**The rules, as built** (TP §3.4.11; the founder's answers of 2026-10-13). A link counts when its `ReferralLinked` comes
before every `EntryAdded` of the referee by chain order: the slot, then the transaction's place in its block (the
block is read once, `getBlock`, only for a tie), then the instruction; until a tied block is read, the link is
`undecided` and earns nothing. The referrer earns 20% of the fee Brot kept on each winning entry the referee made in the
90 days after its first entry's block time, `(fee − from_fee) × entry ÷ V` with V and the fee from the
`CampaignFinalized` snapshot; only `Split` pots count (a one-sided pot's 1%, a void and a late join earn nothing). Nothing
is payable until the campaign has no gap, every baker's early sums equal V and P, the referee's `EntrySettled` is what the
snapshot pays and the `FeeCollected` is `fee − from_fee`; an entry that fails a check is `held`, never paid. The referee's
rebate is the same kept fee on its first 0.4576 SOL of entries, due once its entries reach 2.2879 SOL, capped at
0.05 SOL. Every amount rounds down.

**The weekly routine** prepares the transfers; a person signs them from the operations wallet; no payout key is ever on
the server. The ledger (`referral_payouts`, with its batches) is its own SQLite file, never the indexer's: a rebuilt
indexer file swapped in can never erase what was paid. "Paid" is read from the chain: every transfer from the
operations wallet under a `brot-referral:<batch>:<index>` memo counts, by its signature, whatever the ledger says.

```bash
# On the server, as the indexer's user; the RPC URL from a credential file (REFERRAL_RPC_URL_FILE, else the indexer's).
bun scripts/referral/prepare.ts --indexer <indexer.sqlite> --ledger <ledger.sqlite> --ops <wallet> --dry-run [--new-ledger]
bun scripts/referral/prepare.ts --indexer <indexer.sqlite> --ledger <ledger.sqlite> --ops <wallet> --out <dir> [--new-ledger]
# Where the operations wallet signs (a keypair file or a Ledger), never on the server; ONCE; the URL from a file:
SIGNER=usb://ledger RPC_URL_FILE=<file holding the RPC URL> bash referral-batch-<n>.sh
# Back on the server, 2 minutes later: record what landed (and give up what did not with --cancel <n>).
bun scripts/referral/record.ts --ledger <ledger.sqlite> --ops <wallet> [--cancel <n>]
bun scripts/referral/report.ts --ledger <ledger.sqlite> --batch <n> --out <public file>   # wallets and amounts only
bun scripts/referral/snapshot.ts <ledger.sqlite> <new file>                                # the nightly hook
bun scripts/referral/rehearse.ts   # the signing file with the real CLI on an offline surfnet (throwaway keys)
```

**The signing file runs once.** Each line is sent once; before it, the file looks for that line's memo in the
operations wallet's recent history and skips a line already there; a line that fails is listed at the end and the run
goes on. It refuses another cluster (the genesis hash read at prepare) and another signer, and passes the RPC URL to
the CLI only through a private temporary config, never a command line. **After any stop or failure, do not run it
again:** wait 2 minutes (a blockhash expires and the chain finalizes), run `record` (it books what landed, by memo),
then `record --cancel <n>` (what did not land is owed again), then prepare a new batch. `--cancel` acts only with the
operations wallet the batch was prepared for. Batch numbers never repeat, even after a new or restored ledger reads the
old landings back, and `prepare` refuses an `--out` that already holds that batch's files before writing anything. The
summary says how far back the wallet's history was read: on a node that keeps no full history, the oldest signature
read is not the wallet's first, and a lost ledger could then miss an old payout.

**A line that cannot be credited is held for a person**: a sysvar, a builtin program or precompile, the incinerator,
an executable account, the operations wallet itself, or a line whose transfer fails when `prepare` simulates it. It is
carried with the reason, listed in the summary and never written in the signing file.

A transfer that would leave its wallet below the rent-exempt minimum, read from the RPC for the wallet's size (never a
constant: devnet and mainnet answer 650,240 lamports for an empty wallet, LiteSVM 890,880), is not sent: it is
`carried`, pending in the report, and owed again next week. `prepare` refuses while a batch is open, while the
indexer's file has a transaction pending or skipped or a campaign with a gap, and when the operations wallet cannot pay
the batch, a 5,000-lamport fee per transfer and its own minimum. Only `--new-ledger` starts a ledger.

## Run

```bash
cp services/indexer/.env.example /path/outside/repo/indexer.env   # fill it there, never in the repository
INDEXER_RPC_URL=... INDEXER_DB_PATH=/path/outside/repo/indexer.sqlite bun services/indexer/src/main.ts
INDEXER_RPC_URL=... bun services/indexer/src/rebuild.ts /path/outside/repo/rebuilt.sqlite [live.sqlite]   # a new file only
```

A rebuild reads the live indexer's `INDEXER_CLUSTER` and `INDEXER_CRUMBS_NET_FROM` and pins that cutoff to the new file;
given the live file as its second argument, it refuses an environment whose cutoff differs from the live file's stamp.

`INDEXER_RPC_URL` (or the credential file `INDEXER_RPC_URL_FILE`) carries the provider's key: keep it out of the
repository and the logs (the indexer logs counts and named errors only). The settings are in `.env.example`; the unit
is `deploy/vps/brot-indexer.service` (not installed).

## Tests

`bun test services/indexer` (no cluster: the file, the ingest against a scripted RPC, the points against the SDK's
rule, the ranking, the KPIs and the partner report, the partners file and the content check, feed_history and the
snapshot, the wake-up over a real WebSocket, the alert, the read routes, the settings and the server) and
`bun test tests/indexer` (the program in LiteSVM: whole cycles, each live row against its account and vault, the
rebuild, the points, the read routes, the ranking, the KPIs and the report on that data). The referral's are in
both: `services/indexer/tests/referral-*.test.ts` over hand-built event streams, `tests/indexer/referral-cycle.test.ts`
with the real `user_link_referrer` in LiteSVM.
