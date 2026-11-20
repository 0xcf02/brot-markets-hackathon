# brot-rpc, the `/rpc` relay (Sprint 08)

The only path from a browser or the app to a paid RPC account (TP §3.5, T14; A-5: no client holds a key). It relays
one JSON-RPC 2.0 call per POST, and only the calls Brot's clients make: the twelve methods of
`docs/technical/relay-allowlist.md`, the trace of Sprints 11 to 19, with the arguments the trace saw. It runs on
`127.0.0.1:4202`, behind the tunnel's `/rpc` route, with its own unit (`deploy/vps/brot-rpc.service`), its own
identity and its own provider account, so `/rpc` traffic can never starve the keeper or the read API.

## What it checks, in order

0. **The tunnel's secret:** with `RELAY_TUNNEL_SECRET_FILE` set, a call without Cloudflare's `x-brot-tunnel` header
   (or with another value, compared in constant time) is refused, so no local process can pose as a visitor and forge
   `cf-connecting-ip` or `cf-ipcountry`.
1. **The body:** at most 8 KB (`RELAY_BODY_MAX`); a batch (a JSON array) is refused.
2. **The method:** one of `getAccountInfo`, `getMultipleAccounts`, `getBalance`, `getBlockHeight`,
   `getLatestBlockhash`, `getMinimumBalanceForRentExemption`, `getSignatureStatuses`, `getSignaturesForAddress`,
   `getTransaction`, `simulateTransaction`, `sendTransaction`, and since Sprint 36 `getProgramAccounts` in the site's
   two shapes only (`src/program-accounts.ts`: a campaign's added prizes and a wallet's vouchers, the SDK's
   `accountFilters` and one 32-byte memcmp at offset 3; any other shape refused). Every subscription and the rest are
   refused before the upstream sees them.
3. **The arguments** (`src/allowlist.ts`): addresses and signatures in base58, at most 100 accounts and 16 statuses per
   call, `limit` up to 1,000, the options the trace used and no other (`simulateTransaction`'s `accounts` option, which
   would return any account's data, is refused), base64 for accounts and transactions, `json` for `getTransaction`;
   every option's value typed before it is read (a commitment is one of three strings, a flag a boolean, a slot a
   whole number, `maxRetries` at most 5, `maxSupportedTransactionVersion` 0).
4. **A transaction's programs** (`src/transaction.ts`): every top-level instruction belongs to this program,
   ComputeBudget or Lighthouse; the System Program only as the program's own CPI; never a program named through a
   lookup table. Since Sprint 37 (lane s37c, `src/shapes.ts`), two more, each once and in its exact shape: a
   co-created opening's leading `AdvanceNonceAccount` on the creator's co-signing nonce, and the payer's own USDC
   account (`CreateIdempotent`) of a mint in `RELAY_USDC_MINTS` (base58, comma-separated; empty by default, so none is
   carried; on mainnet Circle's USDC only, checked against the upstream's genesis at start). Since its fix round, the
   co-creator nonce's three acts alone too (`src/nonce-acts.ts`: its creation, its advance, its withdrawal). Their
   shapes are in `docs/technical/relay-allowlist.md`, "Sprint 37".
5. **The country gate:** every opening and every join (`src/instructions.ts`, `GATED`: the three openings, the joins,
   the sealed entry, an added prize, a voucher's join, a Fornada ticket; not the seeder's join since the founder's
   decision of 2026-11-01) is refused when Cloudflare's
   `CF-IPCountry` is on
   `GEO_BLOCK_COUNTRIES`. **The list is empty, so nothing is blocked** (the founder, 2026-10-11). Filling it is the
   founder's decision (K-11, C-11), and only once the header is shown to reach the server through the tunnel (TP §14.4
   C9). On Android the wallet submits through its own RPC, so the gate covers simulation there, not submission.
6. **The client's token bucket** (`src/limits.ts`): keyed by `cf-connecting-ip`, an IPv6 address by its /64, with a
   second bucket per /48 eight times as wide, so one customer's /64s cannot each start full; weighted per method (a
   working guess until each provider's credit weights are measured, TP C32 [AC]); in memory only, swept every ten
   seconds, so an IP leaves memory about a minute after its last call.
7. **The short cache:** a metric account (another program's) or a sysvar for `RELAY_CACHE_MS` (1.5 s by default), the
   rent table for a minute; **never** the program's own accounts (a page acts on its config, campaigns and entries: the
   web smoke through the relay saw a cached config keep showing a pause that had ended), a missing account,
   ProgramData, a signature status, the block height or a blockhash, which the retry guard decides on. The one
   exception: the site's two lists for 3 s, keyed by their kind and 32-byte key (`src/program-accounts.ts`), whose
   misses also take a token from the lists' own buckets, per client and shared (`src/list-gate.ts`) [PROP]. Since
   2026-11-18, an answer made only of Pyth price accounts (owned by its receiver) is kept for `RELAY_PRICE_CACHE_MS`
   (15 s by default). Each open home page reads its feed every 3 s, while devnet's feeds are rewritten every 75 to 90 s,
   so every visitor shares one upstream read per window (`src/accounts.ts`, `allPriceAccounts`).
8. **The daily caps** (`src/daily-caps.ts`, since the hardening of 2026-11-17): each client (an IPv4 address, an IPv6
   /64) and each network (an IPv4 /24, an IPv6 /48, so one network cannot rotate addresses) may spend at most so many
   credits a UTC day, the reads and the signing path counted apart, so a client's reads never spend its own signing
   share; only a call that reaches the upstream counts (a cached answer costs nothing). Over a cap: HTTP 429, `-32001`,
   the same refusal as the token bucket's, which the site already handles (the kit throws on any non-2xx; its readers
   keep their last value or retry, its signing sheets show a network failure), with `Retry-After` to the next UTC
   midnight. The defaults, from the site's real use read in `app/` on 2026-11-17:

   | Setting | Default | Why |
   |---|---|---|
   | `RELAY_CLIENT_DAILY_READS` | 60,000 | the heaviest page (home, a price slide on screen, a wallet) spends about 36 credits a minute, so about 2,200 an hour and 52,000 for a tab visible 24 hours; a typical 15-minute visit (home, a campaign, one join) about 760; a first My entries load 300 to 1,000 |
   | `RELAY_CLIENT_DAILY_SIGNING` | 5,000 | a join spends about 12 on the signing path, one that never lands about 45, an opening 60 to 110: about 400 joins or 45 openings a day |
   | `RELAY_NETWORK_DAILY_READS` | 150,000 | two and a half clients: a household's or a carrier NAT's several people |
   | `RELAY_NETWORK_DAILY_SIGNING` | 15,000 | three clients |

   Against the default budget (500,000, of which 450,000 for reads) one client spends at most 13 % of the reads and
   one network a third: spending them all takes at least 8 addresses in at least 3 networks, each for at least 50
   minutes at the bucket's 20 credits a second (before, one address did it in about six hours and ten in 37 minutes);
   the signing reserve takes at least 10 addresses in 4 networks. Scale the caps with `RELAY_DAILY_BUDGET`. A real
   distributed source can still spend the budget: the Cloudflare rate rule below stays a precondition, and the site's
   steady polling (about 50,000 credits a day for one tab left open) is what sizes the budget itself.
9. **The daily budget:** at most `RELAY_DAILY_BUDGET` credits a UTC day, every client together, a tenth of it kept for
   the signing path (`sendTransaction`, `simulateTransaction`, statuses, heights, blockhashes), so a flood of reads
   still leaves bakers able to sign; a cached answer spends none. The Cloudflare rate rule on `/rpc` is a precondition
   of the route (`deploy/vps/README.md`, "The relay"). Since 2026-11-18 the budget counts **billed credits**: one per
   upstream call, whatever the method's weight (`UPSTREAM_CREDITS`). That is how Helius billed every method on the one
   devnet key that day, `getProgramAccounts` included. The buckets and the daily caps stay weighted: they measure one
   client's share. The key is on the Free plan (about 33k credits a day for every unit), so the server sets
   `RELAY_DAILY_BUDGET=10000`. The caps then scale down with it (`scripts/vps/rpc-cadence.sh --release`: 4,500 weighted
   reads a client and 9,000 a network, about a quarter and a half of the day's reads). Otherwise one client could
   spend the whole day's budget: the key would survive, but the site would read nothing until midnight UTC.

Then the upstream. Account answers are cut by owner (`src/accounts.ts`, D-i: there is no list of accounts): an
account owned by the program, a reader's program (the Pyth receiver, SPL Token, Meteora DAMM v2, SPL Stake Pool,
Vote, Meteora DBC), a program that holds a token's symbol (Metaplex Token Metadata and Token-2022, which name a
graduation curve on the site) or the Sysvar program comes back whole; any other comes back with its owner and size but
no data, so the creation box can still say whose it is. The program's ProgramData is the one exception by address (A-8): only as a
slice of offset 0 and at most 45 bytes.

## Answers

JSON-RPC 2.0, the client's own `id`. Refusals are JSON-RPC errors: `-32700` not JSON, `-32600` not a call, a batch or a
body too large (HTTP 413), `-32601` a method not relayed, `-32602` arguments or options not relayed, `-32001` too many
requests (HTTP 429; a daily cap's refusal says when the counts start again in `Retry-After`), `-32002` the daily budget spent (HTTP 503), `-32003` a program the relay does not carry, `-32004`
a join or an opening from a blocked country, `-32000` the network busy or not answering (HTTP 503 or 502), `-32603`
anything that threw (HTTP 500), with no detail of the upstream and never a stack trace (the server runs with
`development: false`); a call without the tunnel's header, HTTP 403. The upstream's own JSON-RPC errors pass as they
are. `GET /healthz`, the operator's check on the server: the budget left, the cache's and the buckets' sizes. It needs
no tunnel header, and a request that came through Cloudflare (`cf-connecting-ip` set) never gets it.

**Privacy.** The relay keeps the client's IP only as a bucket's key, in memory, and drops an idle bucket; it logs one
line a minute with counts by outcome and the budget left, never the upstream URL, an IP, a header or a parameter. The
daily caps keep no address: each count is keyed by a salted HMAC of the address (or its network), the salt random, in
memory only and renewed with the counts at each UTC midnight, so an IP still leaves memory about a minute after its
last call (the legal review, R1) and yesterday's counts cannot be tied to anyone.

## Run

```bash
cp services/rpc/.env.example /path/outside/repo/rpc.env   # fill it there, never in the repository
set -a; . /path/outside/repo/rpc.env; set +a
bun services/rpc/src/main.ts
curl -s http://127.0.0.1:4202/healthz
```

Not yet: the unit installed on the server, the tunnel's `/rpc` route, the relay's own RPC account with its spending
limit (D4), Cloudflare's two rules, and the site pointed at `/rpc` (`NEXT_PUBLIC_RPC_URL`). Those are the founder's
steps, in the order of `deploy/vps/README.md` ("The relay").

Tests: `bun test services/rpc`, with an in-process fake upstream and no cluster.
