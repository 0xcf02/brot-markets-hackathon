# Read API (Sprint 08, hackathon MVP; the leaderboard, Sprint 13; names and price, Sprint 08; v5 DTOs, Sprint 31; Crumbs, Sprint 34; USDC, Sprint 37)

A read-only service for the site: the campaign list and each campaign, from a chain snapshot kept in memory, and the
devnet leaderboard, from the program's own history. The site never calls the RPC for lists; this service does, once
every 15 s by default.

## The open API with keys (Sprint 38, built and switched off)

`src/keyed/` serves `/api/v1/keyed` (the campaigns, their pools, schedules and results, and a join's unsigned
preparation) to key holders, only while `API_KEYS_ENABLED` is exactly `on`; off (the default, and the unit's value),
nothing is mounted and every keyed path answers as an unknown path, byte for byte. Each request's key is checked and
counted by the ledger (`services/ledger/src/keys/`, `LEDGER_KEYS_ENABLED`) through `API_LEDGER_URL`, with no cache, and
the API fails closed when the ledger cannot say. The keyless routes below do not change. Reference: `docs/api/`;
operations: `deploy/vps/runbooks/api-keys.md`; the limits' measurement: `bench/keyed-load.ts`.

## The question expansion (Sprint 46, lane qs)

QUESTION-FORMATS-SPEC 1.0.2 sections 9, 15 and 18. The leaderboard's history keeps every event the SDK decodes (Sprint 57's A4: the read list, the union of both
builds'; an event the build named by `API_CLUSTER` lacks raises one `event_ahead_of_build`; `API_CLUSTER` goes through
the SDK's `clusterFromName`: devnet's for both of its names, since a local cluster runs the default build [PROP]); any
event of the program the SDK does not decode is skipped and raises `unknown_event` through the keeper's alerter
(`deploy/vps/runbooks/unknown-event.md`), and the history goes on. A known event whose enum value no variant names never
reaches the board: since the fix round it is named and raises `undecodable_event` (with its campaign and `seq`), and
its transaction's other events are kept. The snapshot decodes kinds 9 and 10 by name and never lists an account whose
enum byte no variant names; such an account raises `undecodable_event` too (keyed by its address, with its kind and the
refusal's name; `deploy/vps/runbooks/undecodable-event.md`). No campaign's JSON carries `observed` (a kind 9 tie stores the
Clock's slot there): `tests/questions-dto.test.ts` holds it, with every captured devnet campaign decoded byte for byte.

## USDC (Sprint 37, behind the switch)

A campaign's `currency` (`Sol` or `Usdc`, from its account, since Sprint 31) says what its amounts count: lamports, or
token units of six decimals. Two more indexer routes are forwarded, as the others are (the API only adds, TP §6):
`/campaigns/:address/payouts` (each USDC payout part and where it went: the recipient's ATA, its escrow, or reserved)
and `/wallets/:address/escrows` (a wallet's escrows and what each still owes). The indexer's `/api/v1/escrows`, every
escrow owed, is the keeper's and stays on loopback. The leaderboard's history decodes every event through the SDK and
keeps only the points rule's, so `PayoutReserved`, `TokenFeesSwept` and `EscrowReleased` reach the site through the
indexer's routes, not through it.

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
health's `team_labels_error` names the last failure. **Kind 19's names** (Sprint 49): from the same answer, with no other request, a kind 19 campaign's `cake` (its format, its subjects by group, `order_desc`, the line and its unit, the epochs; `src/cake-names.ts` checks each field and `services/indexer/src/api/cake-names.ts` says what each means), `null` on every other kind and while the indexer has none for the opening. **No GET route takes a wallet:** `?wallet=` is an unknown parameter
(400). A Crumbs balance reaches its owner only through the signed POST routes below (V5-PROGRAM-SPEC 1.0 §9.3).

## Endpoints (`/api/v1`, GET only but the Crumbs routes)

| Path                  | Returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/health`             | `status` (`starting`, `ok`, `stale`), `as_of_slot`, `taken_at`, `campaigns_total`, `last_refresh_error` (an error name, never a URL), `program_last_deploy_slot` and `entries_allowed` (below)                                                                                                                                                                                                                                                                                              |
| `/campaigns`          | `campaigns` with `total`, `offset`, `limit`, `as_of_slot`, `chain_time`. Filters: `state` = `open`, `closed`, `in_review`, `paid`, `void`, `active` (open or closed), `resolved` (in review, paid or void); `limit` 1 to 100 (default 50); `offset`                                                                                                                                                                                                                                          |
| `/campaigns/:address` | one campaign, or 404                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/leaderboard`        | devnet points (Sprint 13), correct calls: `rows` (`rank`, `wallet`, `points`; no `entered` since 2026-10-29, the one field the API ever dropped) of every wallet with an entry (since D20, Sprint 34: a wallet with no correct call at 0, `rank` null; seeder joins left out; a voucher join counted as the baker's), with `total`, `offset`, `limit`, `complete`, `rule`, `both_sides_score` (false: the founder's answer 3a, which also leaves out refunded pots and the creator's own wallet on a burn, lock or stake campaign), `as_of_slot`, `chain_time`. `limit` 1 to 100 (default 50); `offset`. No `wallet` parameter, no success rate and no count of campaigns entered (the privacy review). 503 until the history's first read |
| `/names`              | `names` (`address`, `kind`, `name`: the reviewed names of `content/account-names.json`, checked by the SDK's `parseAccountNames`) and `feeds` (`feed_id`, `symbol`, `account`: the Pyth feeds the program lists, each with its sponsored account), with `chain_time`. No parameters (a query is a 400)                                                                                                                                                                                       |
| `/price`              | `price`: SOL in US$ for display only (`usd`, `source` `pyth`, `published_at`, `fetched_at`, `stale`, `attribution`, `use`), with `chain_time`; 503 until a first price. No parameters                                                                                                                                                                                                                                                                                         |
| `/activity`, `/ranking`, `/wallets/:address/entries`, `/campaigns/:address/activity`, `/campaigns/:address/chance`; since Sprint 37 `/campaigns/:address/payouts` and `/wallets/:address/escrows`; since 2026-11-12 `/closed-campaigns` (the campaigns the program closed, paid or void); since Sprint 47 `/campaigns/:address/cake` (a kind 19 opening's Cake) | the indexer's read routes, forwarded to `API_INDEXER_URL` (below) with the path and query unchanged; the indexer's status, body, `content-type` and `cache-control` come back with the API's CORS |

**The Crumbs routes (Sprint 34; V5-PROGRAM-SPEC 1.0 §9.3; Sprint 32's privacy review).** `POST /api/v1/crumbs/challenge`,
`/balance` and `/redeem` go to the ledger (`services/ledger`, its loopback port) at `API_LEDGER_URL` (`off` by default:
503 `ledger_unavailable`; an http URL on loopback, or the API does not start) at `/v1/crumbs/<route>`. The site and the
API share one origin, so these routes send no CORS header while `API_CORS_ORIGIN` is `*` (no other website can spend a
visitor's limit); with a named origin (a development site on another port), their preflight (`OPTIONS`) answers
`access-control-allow-origin` with it, `access-control-allow-methods: POST`, `access-control-allow-headers:
content-type`, max-age 600. Any other method is 405, and every other route stays GET and HEAD only. The ledger sees exactly two
request headers: `content-type: application/json` and `x-brot-client`, an opaque key the API derives from the
connection: `base64url(HMAC-SHA256(salt, address))` cut to 32 characters, the salt random per process (a restart changes
every key), the address an IPv4 address as is, an IPv4-mapped IPv6 address as its IPv4, and any other IPv6 address cut
to its /64. An `x-brot-client`, cookie, authorization, `x-forwarded-*` or any other header the browser sends never
leaves the API, so the ledger never sees an IP address and cannot pair one with a wallet. The address is the peer's:
behind the server's Cloudflare tunnel every connection comes from loopback, so `API_TRUST_CF_CONNECTING_IP=on` (off by
default) reads Cloudflare's `cf-connecting-ip` instead, only when the peer is loopback, and refuses the request (400
`no_client`) when that header is missing or not an address; leave it off wherever a loopback caller is not the tunnel.
On a shared server any local process could then name any address, so the tunnel also proves itself: with
`API_TUNNEL_SECRET_FILE` (a root-owned systemd credential, at least 32 characters; `API_TUNNEL_SECRET` only on a
development machine) every Crumbs request must carry Cloudflare's `x-brot-tunnel` with that value (a request-header rule
that sets it, as the RPC relay's does), compared in constant time, or it is refused (403 `not_tunnel`) before any header
is read; the start line says `"tunnelSecret": true`. The API limits each request twice first (429 `rate_limited`, a
refused request counted by neither): 20 a minute per key across the three routes, and 200 a minute per network (the
salted key of its IPv6 /48 or IPv4 /24) [PROP: working values]. Each table keeps at most 10,000 keys; past that a new key
counts in one of 1,024 shared buckets picked by a salted hash, as the ledger's limiter does, so a flood of new
addresses throttles only the keys that share its buckets, never every new visitor. Then a body over 4 KB is refused
(413 `too_large`, by its declared length and by what arrives). The ledger's status, body and `content-type` come back,
always with `cache-control: no-store` (a 204, 205 or 304 without a body); a slow ledger (2.5 s) is 504
`ledger_timeout`, a down one 503, an answer over 64 KB 502 `ledger_too_large`, never with the ledger's address. **What
is kept:** the salted keys and their counts, in memory, each forgotten once its minute has passed, by the next request
or a sweep every minute; no address, no wallet, no body. **What is logged:** nothing.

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
campaign's review window ended without a contest, or the campaign settled; a YES on a price campaign only once it settles, since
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

## Rate limits and caching (security hardening, 2026-11-17)

**Who a client is** (`src/client-key.ts`, `trustedClientOf`). Behind the tunnel every connection is loopback, so a
loopback peer is never a client: the client is Cloudflare's `cf-connecting-ip`, read only with
`API_TRUST_CF_CONNECTING_IP=on` and, when `API_TUNNEL_SECRET_FILE` is set, only beside the tunnel's `x-brot-tunnel`
header, which Cloudflare's rule sets on every `/api/v1/` path (`deploy/vps/v5-staging/README.md`, "Cloudflare"). A
request with no client to trust (no header, or the site's own server on loopback) is never put in a per-client bucket
that every visitor would share: it meets the global limits alone. The icons route sends the icon service no client key
for it, and the icon service then counts it in its global limits only.

**The rate limit** (`src/visitor-gate.ts`, `src/edge.ts`), before every route but health, the Crumbs routes and a
mounted keyed API (which keep their own limits): a token bucket per trusted client and one per its network (an IPv4
/24, an IPv6 /48, eight clients wide), keyed by salted HMACs, never an address; one bucket for every request with no
client to trust. Over a bucket: 429 `rate_limited`, `Retry-After` in seconds, `no-store`. The site treats a 429 as no
data for that read (a list keeps its last rows or shows its error; nothing crashes); it never retries health, which is
why health is not counted. The defaults, from the site's real use read in `app/` on 2026-11-17:

| Setting | Default | Why |
|---|---|---|
| `API_RATE_PER_SECOND` | 5 | the steadiest heavy page asks about 22 a minute (the home page's price history on every carousel move with desktop autoplay), 3 without autoplay, My entries 1 |
| `API_BURST` | 150 | a home load is about 27 requests (the campaigns, up to 20 pages of closed campaigns, five activity lists), the leaderboard up to 10, a busy wallet's My entries one per closed campaign (about 100) |
| `API_UNTRUSTED_RATE_PER_SECOND` | 100 | while Cloudflare's rule covers only `/rpc` and the Crumbs routes, every public visitor shares it: room for about 270 visitors at the heaviest steady rate |
| `API_UNTRUSTED_BURST` | 1,000 | about 35 home loads at once; after the rule's change only the site's server (a shared win's preview) and local callers use it |

**The micro-cache** (`src/indexer-cache.ts`): a forwarded indexer GET answered 200 is served from memory for
`API_INDEXER_CACHE_MS` (2,000 by default) to the same path and query, and identical requests in flight share one call
to the indexer, whatever its status; at most 512 answers and 16 MB, the oldest dropped first. HEAD, errors and other
statuses are never kept. It holds the indexer's public answers only, never a request header or an address.

**Cache-control** (`src/edge.ts`), on a 200: health `no-store`; the snapshot's routes (`/campaigns`,
`/campaigns/:address`, `/leaderboard`, `/price`) `public, max-age=0, s-maxage=5`, as the indexer's own; `/names`
`public, max-age=60`; a price account's history `public, max-age=15` (the site polls it every 20 s with the browser's
default cache, so the poll is always fresh and a carousel move back within 15 s costs nothing); a shared win
`public, max-age=60`; every other route keeps its own (the indexer's, the icon service's five minutes), and every
error stays `no-store`. The site fetches every other JSON route with `cache: "no-store"`, and its live features (the
price ticks, the card readings, the campaign page, the win notification, My entries) read `/rpc` or those routes, so no
browser cache can make them stale.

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
