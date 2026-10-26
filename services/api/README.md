# Read API (Sprint 08, hackathon MVP; the leaderboard, Sprint 13; names and price, Sprint 08; v5 DTOs, Sprint 31)

A read-only service for the site: the campaign list and each campaign, from a chain snapshot kept in memory, and the
devnet leaderboard, from the program's own history. The site never calls the RPC for lists; this service does, once
every 15 s by default.

## The v5 campaign (Sprint 31)

Each campaign also carries, from its account and its `PrizeSponsor` accounts in the snapshot (shaped as
`read-api-v5.ts` in `@brot/sdk/schemas`, fields only added): `origin`, `tier`, `currency`, `credit_used`,
`min_entry_lamports`; `schedule` (the opening, entry close and deadline, the review window and contest stages copied at
opening, the seeder window); `sponsors` (the third-party count, the open `PrizeSponsor` count, the pot split, the pot
parts and what was returned, and each prize still on-chain, the creator's own marked); `seeders`; `turbo` (the rates,
both sides, the late parts, the fee, the distributable and what was paid out); `vouchers`.

**The team label** (carried from Sprint 23's review): `creator_is_team` is the indexer's word, decided against the team
in use at the campaign's `CampaignOpened`, read after each snapshot from the indexer's loopback route
`/api/v1/openings?closed=false` and matched by address, id and opening time. The config's current team is never read
for it, so a key added to the team later relabels nothing. While the indexer has no row for an opening (not read yet,
off, failing), only a house opening is the team's, and `creator_is_team_from` says `origin` instead of `indexer`;
health's `team_labels_error` names the last failure. **No route takes a wallet:** `?wallet=` is an unknown parameter
(400), and no Crumbs balance is served here (V5-PROGRAM-SPEC 1.0 §9.3: its owner only).

## Endpoints (`/api/v1`, GET only)

| Path                  | Returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/health`             | `status` (`starting`, `ok`, `stale`), `as_of_slot`, `taken_at`, `campaigns_total`, `last_refresh_error` (an error name, never a URL), `program_last_deploy_slot` and `entries_allowed` (below)                                                                                                                                                                                                                                                                                              |
| `/campaigns`          | `campaigns` with `total`, `offset`, `limit`, `as_of_slot`, `chain_time`. Filters: `state` = `open`, `closed`, `in_review`, `paid`, `void`, `active` (open or closed), `resolved` (in review, paid or void); `limit` 1 to 100 (default 50); `offset`                                                                                                                                                                                                                                          |
| `/campaigns/:address` | one campaign, or 404                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/leaderboard`        | devnet points (Sprint 13): `rows` (`rank`, `wallet`, `points`, `entered`) of the wallets with points, with `total`, `offset`, `limit`, `complete`, `rule`, `both_sides_score` (false: the founder's answer 3a, which also leaves out refunded pots and the creator's own wallet on a burn, lock or stake campaign), `as_of_slot`, `chain_time`. `limit` 1 to 100 (default 50); `offset`. No `wallet` parameter, and no success rate (the privacy review). 503 until the history's first read |
| `/names`              | `names` (`address`, `kind`, `name`: the reviewed names of `content/account-names.json`, checked by the SDK's `parseAccountNames`) and `feeds` (`feed_id`, `symbol`, `account`: the Pyth feeds the program lists, each with its sponsored account), with `chain_time`. No parameters (a query is a 400)                                                                                                                                                                                       |
| `/price`              | `price`: SOL in US$ for display only (`usd`, `source` `pyth`, `published_at`, `fetched_at`, `stale`, `attribution`, `use`), with `chain_time`; 503 until a first price. No parameters                                                                                                                                                                                                                                                                                         |
| `/activity`, `/ranking`, `/wallets/:address/entries`, `/campaigns/:address/activity`, `/campaigns/:address/chance` | the indexer's read routes, forwarded to `API_INDEXER_URL` (below) with the path and query unchanged; the indexer's status, body, `content-type` and `cache-control` come back with the API's CORS |

**`entries_allowed`** (K-11; Sprints 11, 19 and 21 read it) is true only while the snapshot is fresh (`ok`), the
program has not halted entries (its `GlobalConfig` operating level, read with each snapshot) and the operator's switch
`API_ENTRIES_ALLOWED` is `on` (the default; `off` hides every entry panel without touching the chain). It fails closed:
a config the snapshot could not read is false. It is the same for every visitor; the country gate stays in the relay
and the site. **`program_last_deploy_slot`** is the slot of the program's last deploy, read from ProgramData's first 45
bytes with each snapshot (A-8: a client built for another deploy pauses signing), as a string, or null when unread.
Every answer is shaped as its zod schema in `@brot/sdk/schemas` (`read-api.ts`), checked by `tests/contract.test.ts`;
fields are only ever added (TP §6).

Health also says `names_error` (a missing or broken names file keeps the last good list), `price_source` and
`price_error` (the last read's, named), `leaderboard_complete` (`null` with no history; `false` while transactions wait
for a later refresh or after a failed one) and `leaderboard_skipped` (transactions that never read back after five
tries).

**The leaderboard's source (Sprint 13, until the indexer):** every signature of the program at `finalized`, paged back
to the first, and each landed transaction read once and decoded by the SDK; only the events the points rule reads are
kept, in memory, in the order the signatures were listed. It runs on its own loop, so it never holds the campaign
snapshot, with a timeout on every call. A refresh asks only for signatures newer than the last one listed, remembers
every signature it listed, and reads at most `API_HISTORY_PER_REFRESH` transactions (default 200); one that does not
read back goes to the back of the queue and is skipped after five tries. A 429 is the node's rate limit, not the
transaction's: it spends no try, the transaction keeps its place, and the refresh reads nothing more until the next
one. The public devnet RPC allows ten `getTransaction` per ten seconds per address, so a first start on its 70
transactions took nine refreshes (2026-10-13); counting 429s as tries had skipped 36 to 40 of them. A first start on a
long history takes several refreshes. A restart reads the history again. Set `API_HISTORY_RPC_URL` to read the history through another RPC (or
another key), so its bursts never spend the snapshot's rate limit: the public devnet RPC answers 429 under load, and a
429 on the snapshot turns health "stale", which hides the entry panel.

The rule is the SDK's `pointsTable`: 1 point per campaign entered on the side that won, once the result is final (the
6-hour review ended without a contest, or the campaign settled; a YES on a price campaign only once it settles, since
its late entries are known then). Each `CampaignOpened` starts a new campaign at its address, since a closed
campaign's id can be opened again.

**Leaving the ranking** (the privacy review, TP §8.2). A wallet's owner asks on X. The team asks for a message signed
by that wallet, for example `solana sign-offchain-message "Remove <address> from the Brot devnet leaderboard"`, and
checks it with `solana verify-offchain-signature` before adding the address to the file named by
`API_LEADERBOARD_HIDDEN`: a JSON array of base58 addresses, on the server, outside the repository, never committed and
never served (a public list of who asked to leave would itself disclose them). The API reads it again on every refresh;
a file that does not parse keeps the last good list. The chain itself cannot be changed; the ranking is Brot's view.

Amounts are lamport strings, times Unix seconds, addresses base58. An unknown parameter or a bad value is a 400
`{"error": {"code": "bad_query", "message": ...}}`. A request before the first snapshot is a 503.

**The indexer's routes (Sprint 08, the founder's routing answer (a), 2026-10-13).** The five routes above go to the
indexer (`services/indexer`, loopback port 4201) as GET or HEAD, with no request header but `accept`: no cookie,
authorization or client address leaves the API. A slow indexer (2.5 s) answers 504 `indexer_timeout`; a down one, or
`API_INDEXER_URL=off`, 503 `indexer_unavailable`; an answer over 1 MB, 502 `indexer_too_large`; never with the
indexer's address. `API_INDEXER_URL` must be an http URL on loopback, or the API does not start.

**The display price (Sprint 08, D-f).** Pyth's SOL/USD sponsored account, read through `API_RPC_URL` every
`API_PRICE_REFRESH_MS` (default 3 minutes): the price the program charges an opening at. A failed read keeps the last
good price and names the error; a price older than ten minutes is served as stale, and none older than a day is served.
Display only; the program never reads it. There is no CoinGecko: Ronaldo dropped it on 2026-10-11 (2b), after the legal
review of its terms (`docs/legal/2026-10-11-sprint-08-legal-review.md`).

## Run

```bash
cp services/api/.env.example /path/outside/repo/api.env   # fill it there, never in the repository
set -a; . /path/outside/repo/api.env; set +a
bun services/api/src/main.ts
curl -s http://127.0.0.1:4220/api/v1/health
```

## Not in this MVP

The SQLite indexer itself (`services/indexer`, whose read routes this API forwards), the relay (`brot-rpc`, in
`services/rpc`), and a public address. Those are the rest of Sprint 08 (`docs/sprints/sprint-08-indexer-api-points.md`).
The state "closed because the outcome is knowable" needs each metric account, so a campaign shows Open until its entries
close by time or epoch.

Tests: `bun test services/api` (no cluster); the leaderboard against the program in LiteSVM: `bun test tests/api`.
