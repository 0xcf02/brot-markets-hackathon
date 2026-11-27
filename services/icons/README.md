# services/icons — a token's picture, served by Brot

Sprint 43, Part B (`docs/sprints/sprint-43-pool-price-average.md` §7.2). The site shows a token's icon beside its
ticker and mint. The picture's URL is the token creator's choice, so the visitor's browser never loads it: this
service reads the mint's metadata on-chain, fetches the picture under strict rules, checks it, keeps it on disk and
serves it. The public reaches it only as `GET /api/v1/icons/<mint>` through the read API (`API_ICONS_URL`,
`services/api/src/icons-proxy.ts`), so on `v5.brot.markets` the image comes from the site's own origin.

## What it does, in order

1. The mint must be an initialized mint, classic SPL Token or Token-2022 (`isMintAccount`). A request names a mint
   only, never a URL.
2. The metadata `uri`: the mint's own TokenMetadata extension, else its Metaplex metadata account (owner checked first).
3. The URL rules (`src/url.ts`): `https` on 443, no credentials, at most 2,048 characters; `ipfs://`, `ar://` and IPFS
   path or subdomain links rewritten to the configured gateways (the creator's text only, never a redirect's target).
4. The address rule (`src/address.ts`): the host resolved once, every address public, the connection made to the
   checked address with the host name kept for TLS (`src/guarded-get.ts`). At most two redirects, each checked again.
5. Limits: 3 s to the answer's head, 5 s per GET, 10 s and three redirects per fetch, 4 s for the RPC read; 64 KiB
   for the JSON, 512 KiB for the picture, cut while reading.
6. The picture by its own bytes (`src/image.ts`): PNG, JPEG, GIF or WebP, each side 1 to 2,048 px, an animated one's
   frames together within one 2,048 square (`src/frames.ts`). SVG and HTML never.
7. Kept under `ICONS_DIR` by its SHA-256 (written atomically), indexed in SQLite; fresh 7 days, a failure 1 day, no
   metadata 5 minutes; an address that is not a mint is not kept. Swept every ten minutes and kept under
   `ICONS_MAX_BYTES`, oldest first.
8. Served with its detected type, `nosniff`, `default-src 'none'`, an ETag and `Cache-Control: public, max-age=300`.

At most 2 fetches at a time and 60 a minute; fetches a visitor starts at most 20 a minute, 6 per client and 12 per network
(the read API's salted keys of the address and of its /24 or /48, counted in memory for the minute). A request without
those keys (the read API had no client to trust: no tunnel header) counts in the global limits alone since 2026-11-17,
never in one bucket every visitor shares. Over a limit: no icon for now, and the site draws its letter.

## The token list (§7.4)

With `ICONS_TOKENS=devnet` (or `mainnet`), the service also builds the list the opening form searches by ticker, at
start and every `ICONS_TOKENS_MS` (an hour), and serves it whole as `GET /api/v1/tokens` (through the read API, as the
icons): the browser filters it, so what a creator types is never sent.

1. Every Raydium CPMM pool of the cluster quoted in wSOL or the config's USDC: one `getProgramAccounts` per quote mint
   and side (offsets 168 and 200), each slice only the vaults and the mints; then each quote vault's eight bytes.
   Measured on devnet on 2026-11-12 through the keyed RPC: 14,456 pools, 12,440 quoted in SOL or USDC, in about 2 s.
2. The pools whose quote side reaches a tenth of the floor (slot 0) are read whole: the pool, its record, its token's
   mint and metadata (about 280 on devnet; the pass took 29 s).
3. Each is checked as the opening box checks it, in the program's order (`src/tokens/build.ts`): the kind's five
   parameters, trading, the record, the mint, the floor, the age. A pool that fails keeps its error's name; the site
   says why in a few words and never lets it be picked. The ticker only as `tickerOf` prints it; no name, no free
   text. Activity: the record's last entry and how many entries the last day holds.
4. The openable tokens' icons are warmed after each pass. A failed pass keeps the last list.

## Settings (environment only)

| Variable                   | Meaning                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ICONS_RPC_URL`            | Required. The RPC the mints are read through, on the cluster the campaigns live on. A secret: never logged                                                          |
| `ICONS_DIR`                | Required. An absolute path outside the repository; created 0700                                                                                                     |
| `ICONS_HOST`, `ICONS_PORT` | Loopback only; `127.0.0.1:4204` by default                                                                                                                          |
| `ICONS_IPFS_GATEWAY`       | Recommended `https://ipfs.filebase.io` (measured 1 s on 2026-11-09; Pinata 6 s, over the cap; `ipfs.io` and `dweb.link` answer 429). Unset: IPFS links have no icon |
| `ICONS_ARWEAVE_GATEWAY`    | Recommended `https://arweave.net`. Unset: `ar://` links have no icon                                                                                                |
| `ICONS_HIDDEN`             | A JSON array of mints whose icon is hidden, re-read every minute                                                                                                    |
| `ICONS_RPC_URL_FILE`       | A systemd credential file holding `ICONS_RPC_URL`, read once (the v5 unit's way)                                                                                    |
| `ICONS_TOKENS`             | `off` (default), `devnet` or `mainnet`: the token list of that cluster's CPMM pools                                                                                 |
| `ICONS_TOKENS_MS`          | How often the token list is rebuilt; an hour by default                                                                                                             |
| `ICONS_CAMPAIGNS_URL`      | The read API on loopback, to warm the campaigns' tokens; `off` by default                                                                                           |
| `ICONS_PREFETCH_MS`        | How often it warms them; 10 minutes by default                                                                                                                      |
| `ICONS_MAX_BYTES`          | The most bytes of pictures kept on disk; 256 MiB by default                                                                                                         |

The read API forwards to it when `API_ICONS_URL` names it (loopback, `off` by default).

## Hiding an icon

Any team role may ask (answer 5). Add the mint to the `ICONS_HIDDEN` file on the server:

```json
["<mint address>"]
```

Within a minute the service answers "no icon" for it and deletes its file. Browsers and the edge
keep a picture at most five minutes.

## Logs and privacy

One line of counts by outcome every ten minutes (`ok`, `not_raster`, `limited_demand`, ...). No visitor address, no
client key, no mint and no URL is logged or written. The privacy review is §7.3 of the sprint file.

## Not yet

The install on the v5 server (a unit, its user, `ICONS_DIR`, `API_ICONS_URL` in the API's env) is not in this branch;
until it is, the API answers the route with 503 and the site draws each token's letter.
