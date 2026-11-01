# Brot Markets open API: reference

> **Written, not published.** This API is built and switched off (Sprint 38, 2026-10-31). It opens to key holders
> from the third month after the mainnet launch [FD 2026-10-24; FD 2026-10-31, Ronaldo, "Construir já, sem publicar",
> to review with the partners]. Nothing here is announced, and no date is set. Examples: [examples.md](examples.md).

The open API is for bots and agents: it reads the campaigns and prepares a join for the caller's own wallet to sign.
It is the public read API's data (the site's, `/api/v1`, which stays open and keyless) behind a key with a quota,
plus one preparation route. **It never signs, never holds a key of yours and never asks for one.**

## Authentication

Every request carries the key the Brot team issued you:

```http
Authorization: Bearer brot_<id>_<secret>
```

(The scheme `Bearer` is read in any case.)

- `<id>` is 12 lowercase hex characters, public (it names your key in our records and in the `x-brot-key-id` header);
  `<secret>` is 43 base64url characters. The whole string is the key.
- The key is made in the team's browser and shown once; Brot keeps only its SHA-256. A lost key cannot be recovered:
  ask for a rotation (a new key; the old one stops at once).
- Keep the key on a server or in your bot's secret store. **Never put it in a web page**: the API sends no CORS headers,
  so browsers on other sites cannot read its answers.
- Keys are issued by the team, one daily quota each; there is no self-service sign-up.

## Base URL and conventions

`https://brot.markets/api/v1/keyed` once published.

| Convention | Rule |
|---|---|
| Values | Amounts are strings of whole lamports (or USDC units of 6 decimals when a campaign's `currency` is `Usdc`); addresses base58; times Unix seconds, UTC |
| Freshness | Every read carries `as_of_slot` and `chain_time` (the chain snapshot the answer comes from, refreshed about every 15 s) |
| Errors | `{ "error": { "code", "message" } }`, never a stack trace. An unknown query parameter is a 400 |
| Change | Fields are only ever added. A field you do not know: ignore it |
| Caching | Every answer is `cache-control: no-store` |
| Quota headers | After the key is accepted: `x-brot-key-id`, `x-brot-quota-limit`, `x-brot-quota-used` (today, UTC) |

## Routes

| Method and path | Returns |
|---|---|
| `GET /campaigns` | `campaigns`, `total`, `offset`, `limit`, `as_of_slot`, `chain_time`: each campaign exactly as the public `/api/v1/campaigns` shapes it. Filters: `state` = `open`, `closed`, `in_review`, `paid`, `void`, `active` (open or closed), `resolved` (in review, paid or void); `limit` 1 to 100 (50); `offset` |
| `GET /campaigns/:address` | `campaign`, with `as_of_slot` and `chain_time`; 404 if none. No parameters |
| `GET /pools` | `pools`: per campaign, `address`, `id`, `state`, `currency`, `pool_yes`, `pool_no`, `prize_lamports`, `min_entry_lamports`, `entries_count`, `seeders`, `turbo` (the Turbo pool), `vouchers`, `sponsors` (the added prizes' totals; each prize is on `/campaigns/:address`). Same filters as `/campaigns` |
| `GET /schedules` | `schedules`: per campaign, `address`, `id`, `state`, `schedule` (`opens_at`, `entries_close_at`, `deadline_at`, `review_window_secs`, `contest_stage1_secs`, `contest_stage2_secs`, `seeder_until`), `review_ends_at`, `resolved_at`. Same filters |
| `GET /results` | `results`: the resolved campaigns (in review, paid or void), each with `kind`, `status`, `outcome`, `resolved_at`, `review_ends_at`, `currency`, `pool_yes`, `pool_no`, `prize_lamports`. `state` takes only `in_review`, `paid`, `void` or `resolved` (the default) |
| `POST /joins/prepare` | A join prepared for your wallet to sign (below) |

`HEAD` works wherever `GET` does. Every list answer's field names are the public read API's (see
`services/api/README.md`); a field means the same thing in both.

What the API never serves, with or without a key: a wallet's Crumbs, any private field of the team's registries, or
anything that lets one key see another person's data. There is no wallet parameter on any read.

## Preparing a join

`POST /joins/prepare` with a JSON body of exactly these fields (any other field is refused, 400 `bad_terms`, without
echoing its name; at most 2 KB):

| Field | Type | |
|---|---|---|
| `wallet` | base58 address | Your **public** address: it pays and signs. Never send a private key or a seed phrase: the API refuses anything that is not an address's shape, and no other field is taken. **A 32-byte seed has an address's shape**: the API cannot tell it apart, and it would be sent to our RPC provider. Never paste one |
| `campaign` | base58 address | The campaign's address |
| `side` | `"yes"` or `"no"` | |
| `amount` | string | Lamports (USDC units for a USDC campaign), at least the campaign's `min_entry_lamports` |
| `turbo` | boolean, optional | Add the Turbo at the campaign's rate |
| `slippage_bps` | integer 0 to 2000, optional | How far the pot may move against you before the program refuses the join (default 100) |
| `expected_entry_total` | string, optional | On a retry, the `expected_entry_total` of the first answer (the retry guard: a join that already landed makes the retry fail instead of entering twice) |

The answer (200) is the SDK's preparation (A-3: re-read the chain, check every rule as the program does, build, summarise,
simulate):

- `ok: true`, `stage: "ready"`: `transaction` (base64 wire bytes, `encoding: "base64"`, every signature slot empty),
  `lifetime` (`blockhash`, `last_valid_block_height`: sign and send before that height), `expected_entry_total` (save it
  before you sign), `min_return_bps`, `check`, `summary` (the deterministic summary of those very bytes: `trusted`,
  `lines`, `fee_payer`, `network_fee_at_most`, `lamports_at_most`, ...), `simulation` (`ok`, `units_consumed`, `logs`,
  the program's error if any) and `debit` (`amount`, `turbo`, `rents`, `network_fee`, `total`; `usdc` on a USDC campaign).
- `ok: false` with its `stage`: `check` (a rule refuses it: `refusal.code`, `refusal.name`, `refusal.message`, as the
  program names it), `funds` (a USDC account cannot pay) or `simulation` (the cluster refused it: `simulation` and
  `summary`).

Then decode the bytes, **summarise them yourself** with the SDK, sign in your own wallet and send through your own RPC
([examples.md](examples.md)). Entries cannot be withdrawn.

## Errors

| Status | `code` | When |
|---|---|---|
| 400 | `bad_query`, `bad_terms`, `no_client` | An unknown or bad parameter; terms that are not a join's; the client's address unreadable |
| 401 | `missing_key`, `invalid_key` | No key or not a key's shape; a key unknown or revoked |
| 403 | `not_tunnel` | The request did not come through brot.markets |
| 404 | `not_found` | No such route or campaign |
| 405 | `method_not_allowed` | |
| 413 | `too_large` | A body over 2 KB |
| 429 | `rate_limited`, `quota_exhausted` | A limit below; `retry-after` says when (seconds; for the quota, the next UTC midnight) |
| 500 | `internal` | An unexpected failure, never a stack trace |
| 502, 503, 504 | `prepare_failed`, `busy`, `keys_unavailable`, `starting`, `program_upgraded`, `prepare_timeout` | Try again later; `retry-after` when known. If keys cannot be checked, every request is refused: the API fails closed. A preparation waits for the first chain read (`starting`); one past 15 s is stopped and its chain reads aborted (`prepare_timeout`) |

**The order of the checks.** A request is checked for its route, method, parameters, body and the preparation limits
before the key's quota is counted; the key's check is the last step before the work. So a request refused for any of
those reasons does not spend quota. A request with no key, or a malformed one, counts against a small shared limit of
its own.

## Limits [PROP]

| Limit | Value |
|---|---|
| Daily quota | Set per key by the team (10,000 requests a UTC day unless agreed otherwise), counted on every request the key passes |
| Per key | 60 requests a minute |
| Per client address | 120 requests a minute |
| Per network (an IPv4 /24, an IPv6 /48) | 600 requests a minute |
| Requests without a valid-looking key | 120 a minute, all clients together |
| Join preparations | 10 a minute per key; 20 a minute and 2 at once across all keys (each is a simulation on the chain) |
| All accepted requests together | 1,200 a minute, and at most 150 key checks a second |

Each client address is counted as a salted hash in memory for about a minute (an IPv6 address by its /64), never
written to disk or to a log.

The values are working values, sized for the shared server; they may change before publication.

## What Brot keeps

Per key: its id, its SHA-256, its daily quota, who in the team issued or revoked it and when, and the holder's label
and optional contact (never an email, until the founders decide otherwise [PROP]). Per key and UTC day: a request count,
kept 90 days. No address, path, parameter or wallet is recorded. A holder's label and contact are erased on request
(once none of their keys is active), and 90 days after their last key is revoked: at once from our file; our host's own
server backups keep a copy up to 30 days more. To see, correct or erase what we keep: privacy@brot.markets, answered
within 15 days. The full notice: the Privacy Policy's section for key holders, and the key holders' terms, sent before
your key.

**Who else sees a request.** Cloudflare carries every request to our server and sees it as it passes, including the
`Authorization` header and a preparation's body. A preparation's wallet address and terms go to our RPC provider, which
reads Solana for us and runs the simulation. Neither is told anything else by us.

## For operators only

The API is switched off by `API_KEYS_ENABLED` (on only when exactly `on`) in the read API's unit, and the ledger's
key file and routes by `LEDGER_KEYS_ENABLED`. On, both need the shared secret by which the API and the ledger prove each
other (`API_KEYS_SECRET_FILE`, `LEDGER_KEYS_SECRET_FILE`), and the API also needs Cloudflare's client address and the
tunnel secret; without them the API refuses to start and the ledger mounts no key route. While off, every path under `/api/v1/keyed` answers exactly as any
unknown path (404 for GET and HEAD, the API's 405 for other methods), byte for byte: nothing tells a scanner the API
exists. Issuing, rotating, revoking, a leaked key, the purge and the flip: `deploy/vps/runbooks/api-keys.md`.
