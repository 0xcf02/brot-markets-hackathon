# services/ledger — the ledger service (Sprints 31 and 32)

What the chain cannot give back, kept off-chain (V5-PROGRAM-SPEC 1.0 §9.1 to §9.4; flows §3.10, §3.11, §3.13, §3.14):
one SQLite file per domain (`bun:sqlite`, WAL), each a registered K-05 exception (`K-05-REGISTER.md`), on loopback
(127.0.0.1:4203), under its own identity (`brot-ledger`), with a nightly backup. It holds no key that can move money and
never prepares, signs or sends a payout itself: the payouts are commands a person runs (`scripts/payouts/`), and each
plan is signed by a person with the payer's own wallet, through one fixed, committed signer (A-1). Since Sprint 32 it
also computes what each program pays (the statements below), keeps the BD and sponsor registries and the Crumbs
redemptions, and answers a wallet's Crumbs to that wallet alone.

## Domains

| File | Holds | Built in |
|---|---|---|
| `prices.sqlite` (version 3) | SOL/USD at a fixed cadence, each row with its source; a person's prices for gaps; each PRICE_MISSING join's value, frozen at its first use (`join_values`, `src/prices/frozen.ts`, Sprint 32) | Sprint 31 |
| `payouts-bd.sqlite`, `payouts-sponsor-bd.sqlite`, `payouts-seeder-rebate.sqlite`, `payouts-vouchers.sqlite` | One payout ledger per program: batches, lines (SOL, or USDC for the BD's fixed pay), fundings, the scan's place | Sprint 31 |
| `bd.sqlite` (version 2) | The BD registry in its team-signed log (`src/bd/registry.ts`); the BDs' names, contacts and contract references beside it, outside the signed text (`private_fields`, `src/bd/private.ts`) | Sprint 32 |
| `sponsors.sqlite` (version 2) | The sponsor registry in its log (`src/bd/sponsors.ts`); names and logos in `private_fields` | Sprint 32 |
| `crumbs.sqlite` (version 3) | The redemptions each wallet's owner signed, their placements by 1,000-Crumb units and the closed weeks of the fund (`src/crumbs/schema.ts`), beside its log | Sprint 32 |
| `levain.sqlite` | Its team-signed log, for Sprint 33's page; the goals are computed, not stored (`src/levain/goals.ts`) | The log, Sprint 31 |

Each file carries its own `application_id` and version and a `ledger_meta` naming its domain (and a payout ledger's
program and memo prefix), so none opens as another's, the indexer's file and the referral ledger included.

**The record log.** A record is the text a team key signed: a first line `brot-ledger-record/2 <domain> <seq>
<prev_hash>` (its place and its predecessor's hash, from `nextLink`), then the record's canonical JSON (domain, kind,
subject, body, time). A signature is used once, the record's time must be within the last 10 minutes (a minute ahead at
most) and after its predecessor's, and each row is chained to the one before by SHA-256, so no row can be rewritten or
re-hashed without a team key. Each nightly backup runs `verifyChain` (every place, link, time, hash and signature),
checks the last good backup's heads, publishes each head on the system journal, and is marked good only when all of it
holds.

## The price ledger

`LEDGER_PRICE_SOURCE=chain` reads the sponsored SOL/USD account (`7Avi…HmyE`, the account every join reads) at
`finalized` through `LEDGER_PRICE_RPC_URL` (a credential, `https://` only), after checking the RPC's genesis hash against
`LEDGER_CLUSTER` (as the keeper does); `hermes` reads Pyth's price service through `LEDGER_HERMES_API_KEY` (a
credential); one read every `LEDGER_PRICE_POLL_MS` (15 s by default, a working value to confirm), kept once per publish
time. With no new row for 120 s, `/healthz` answers 503 `stale` and the service writes a `ledger_price_stale` alert line
(runbook `deploy/vps/runbooks/ledger-price-stale.md`).

**Gaps.** The chain cannot give back an account's past bytes. `scripts/ledger/price-backfill.ts` asks Hermes for each
time of a range that no recorded price covers (the key from the environment only); **Hermes was not checked live with a
key**: the source is built to Pyth's documentation (the key in the `Authorization` header, `/v2/updates/price/latest`
and `/v2/updates/price/<publish_time>`) and tested on a fake. A short gap may be a person's price
(`scripts/ledger/price-add.ts`): from a named source with a note, at the feed's exponent (−8), within 15% of the recorded
prices within 6 h (both working values, to confirm), never in the future, and `--by` an operator id (`role:cto`,
`role:ops`, `role:admin`, `role:team` or `key:<short fingerprint>`), never a person's name.

**The valuation rule of each use** (`src/prices/valuation.ts`):

- a join is worth the `usd_micros` the program recorded at entry, locked; only a PRICE_MISSING join takes the ledger's
  price nearest its block time within the config's `entry_price_max_age`, the latest at or before it first, then the
  earliest after, then a person's; a recorded price wider than the config's `max_price_conf_bps` is never used;
  otherwise it is held, never valued at zero (`src/prices/crumbs-fill.ts` fills the indexer's Crumbs inputs this way);
- the BD bands and the US$1M test of the fixed pay count the month's joins of the BD's creators, each valued as a join;
- the fixed US$1,000 takes no price: it is paid directly in USDC, never converted to SOL (Ronaldo, 2026-10-25);
- the Levain goals count the creator's joins, each valued as a join.

## The weekly payout pipeline

Generalized from the referral routine: per program a memo prefix (`brot-bd`, `brot-sponsor-bd`, `brot-seeder-rebate`,
`brot-voucher`) and a ledger, named `payouts-<program>.sqlite`. Each week, for each program:

1. **Approve.** `prepare --dry-run` reads the program's statement (a JSON file its engine writes, Sprint 32: each wallet
   with what it has earned so far, and for a BD its fixed pay in USDC as `earned_usdc`), syncs the ledger with the
   payer's history, and prints the batch, the **digest of its lines** and its own **funding**: what this batch needs (its
   SOL lines, a network fee per line, a voucher's rent per voucher, a USDC account's rent per fixed pay that creates one)
   and, for the fixed pays, its USDC, less what the multisig vault already sent under `brot-funding:<program>:<batch>`,
   plus what keeps the payer at its own minimum beside its other programs' open batches (Ronaldo, 2026-10-25). The
   operations wallet receives only that; the voucher authority only the week's Crumbs fund, the vouchers' rent (back
   when a voucher is spent or reclaimed) and the fees.
2. **Fund.** The multisig vault sends it, SOL and USDC, under that memo (a Squads proposal; Sprint 33's panel). Only the
   vault named by `--multisig` counts; anyone else's transfer is kept as evidence and never counted.
3. **Prepare.** `prepare --approved <digest> --out <dir>` once this batch's own funding is there (refused before, and
   with any other digest). It writes the summary and the **plan** (JSON, never a script) new, each with mode 0600, in a
   0700 directory, then records the batch with the plan's SHA-256 and its NOT_AFTER time (24 h by default,
   `--valid-hours` 1 to 168); a failed record removes the files.
4. **Sign.** Where the operations wallet signs, once: `scripts/payouts/sign.ts --plan <file> --sha256 <hex>
   --approved <digest>`, the digest copied from the multisig's approval record. It checks every field of the plan, the
   digest, the batch's lock on this machine (`~/.brot-payouts/locks/<key>.lock`, keyed by the cluster, payer, program and
   batch: a batch started once never runs again here, whatever file carries it), the cluster and the signer through the
   CLI, NOT_AFTER against the chain's clock, the payer's history at `confirmed` back to the prepare slot (a line memo of
   the program in a transaction the payer signed refuses it: a replay, or a cancelled batch signed late; so does the
   vault's funding of a later batch: the plan is superseded; a stranger's memo counts for nothing), the vault's funding
   read back, the payer's balance at
   `confirmed`, and for a fixed pay the mint (the cluster's, `src/config.ts`), its 6 decimals, the source (the payer's own
   USDC account) and each receiving account's derivation. It prints every line and the batch's totals and waits for the
   person to type `send <program> <batch>`; then it takes the lock, runs the chain's checks again, and sends one `solana
   transfer` per SOL line and one `spl-token transfer` per USDC line, each value its own argument, each confirmed at
   `confirmed` before the next; a send not confirmed stops the run. The
   CLI's output is captured and a failure told with its URLs redacted. The voucher batches are signed in the panel.
5. **Record.** `record --multisig <vault>` reads the payer's history (and its USDC account's) and books each line by its
   memo, and each funding by its own.
6. **Report.** `report` writes the public report: wallets and amounts in SOL and the fixed pay in USDC (the voucher
   batches in totals only), the batch's totals, the funding asked and received.

No program adds another's amounts up and no command holds a line back for a cap: the 40% cap on what leaves Brot's fee
(the fixed pay counted at its USD value) is a documented rule only (§9.4, Ronaldo, 2026-10-25).

```bash
# As the ledger's user; the RPC URL from a credential file, never on the command line.
PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/prepare.ts --program bd --ledger <dir>/payouts-bd.sqlite \
  --payer <operations wallet> --multisig <vault> --statement <bd-statement.json> --dry-run [--new-ledger]
PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/prepare.ts --program bd --ledger <dir>/payouts-bd.sqlite \
  --payer <operations wallet> --multisig <vault> --statement <bd-statement.json> --approved <digest> --out <dir>
SIGNER=usb://ledger PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/sign.ts --plan bd-batch-<n>.json --sha256 <hex> \
  --approved <the lines' digest, from the multisig's approval record>
PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/record.ts --program bd --ledger <file> --payer <wallet> \
  --multisig <vault> [--cancel <n>]
bun scripts/payouts/report.ts --program bd --ledger <file> --batch <n> --out <new file, mode 0600>
```

On a local cluster `PAYOUTS_USDC_MINT` names the USDC mint; devnet's and mainnet's come from `src/config.ts`. The
signer's `spl-token` flags and its creation of a missing account follow the CLI's documentation and are confirmed on
devnet at gate G-devnet, before any mainnet batch.

## The statements, the registries and the Crumbs (Sprint 32)

Each program's statement is computed from the indexer's file (read-only, in one read transaction, refused while the
indexer holds a signature it has not ingested or a campaign has a gap in its events, and refused unless it was built
from the cluster `--cluster` names: the cluster stamp the indexer records at its start, its RPC's genesis hash or, for
a Surfpool fork, `fork:<hash>`, which only `local` accepts), the price ledger and the registries, each ledger file
bound to the same cluster when it was created, and is written by `scripts/statements/write.ts` as the pipeline's input
above, with a detail file naming every campaign, month, prize, rebate or voucher behind each lamport and what is held
and why. The statement carries that stamp, and `prepare` refuses one whose stamp is not its RPC's. Every rule and rounding is in one
file, labelled ([FD] the founders', [PROP] a default to confirm): `src/bd/rules.ts` and `src/crumbs/rules.ts`. Every
amount is cumulative and rounded down to the lamport once per campaign, so a statement only grows and the pipeline never
pays a lamport twice: a PRICE_MISSING join is valued once, 24 hours after it at the earliest so a backfill or a person's
price comes first [PROP], and frozen in the price ledger (`src/prices/frozen.ts`, which keeps no time of the valuation);
a registry change counts from 600 seconds after the ledger recorded it, never from the time its record carries; and an
event the chain gave no block time is placed by the known times around it, so it holds only a month it may fall in.

- **BDs** (`src/bd/`). The registry's records (`bd.register`, `bd.wallet`, `bd.link`, `bd.unlink`, `bd.end`), each signed
  by a team key, never by the BD's own wallet; a BD is `bd-<n>`, never a name, and a record carries its five fields and
  no other. A campaign belongs to the BD its creator was linked to when it opened; a link lives month to month, one
  month without a delivery being the grace and two ending it (`links.ts`, `delivery.ts`). Per BD and finalization month
  the counted volume picks the band (10%, 13.33%, 16.67%, 20% of the fee, read as 3/30 to 6/30); while a join of the
  month has no price, the month pays at the band its valued volume already reaches, a lower bound, and rises once the
  price is in. The referring BD gets 5% for 90 days, both within 25% of each campaign's fee, and a month whose volume reached
  US$1M pays 1,000 USDC once it is over (`statement.ts`). The sponsor's BD gets 10% of Brot's part of each third-party
  prize (`sponsor-bd.ts`). Each amount goes to the payout wallet in force when it was earned. `--bd <bd-n>` writes one
  BD's own months, campaigns (without its referrer's share or wallet), referrals and holds alone, the file to send that
  BD. A BD's wallet never signs a record that names that BD, as a referrer or a sponsor's BD either.
- **Seeders** (`src/seeders/rebate.ts`): 0.05% of each seeder join of a finalized pot, refunds and late joins left out.
- **Levain goals** (`src/levain/goals.ts`, `scripts/levain/goals.ts`): level 2 at US$60,000 and 100 wallets, level 3 at
  US$250,000 and 350, each reached level's `credits_set` package written for the credits authority, with the cluster's
  genesis hash; nothing signed. A BD's wallets leave its creators' counts from the later of the wallet's and the link's
  time, so a later link never shrinks a count.
- **Crumbs** (`src/crumbs/`): 1 per US$1 of on-time losing entries, per campaign; a balance computed each time, never
  stored, and **answered only to its owner**: `POST /v1/crumbs/challenge`, then `/v1/crumbs/balance` or
  `/v1/crumbs/redeem` with the issued text signed by the wallet, on with `LEDGER_INDEXER_PATH` only (the read API and
  the site carry them at Sprint 34). The text is Sign-In With Solana's (`brot.markets wants you to sign in…`), valid 5
  minutes, its nonce used once and its request id the ledger's own HMAC, so nothing is stored per wallet and no one can
  push an owner's challenge out. Each route is limited per client first (`x-brot-client`, which the read API sets; past
  10,000 clients, new names count in 1,024 salted hashed buckets), before any body is read; an answer that verified
  then counts against its wallet's limit and, only for a wallet with Crumbs inputs, the route's shared budget, neither
  counted unless both have room, so neither garbage nor throwaway keys lock owners out; a body is 4 KB at most (413). Each week
  `scripts/crumbs/week.ts` closes the fund (10% of the week's fee base, a fee that cannot be counted left out and named)
  and places the queued redemptions, oldest first, by 1,000-Crumb units at US$2 each, in one transaction, so a
  redemption larger than a week's cap is placed over several and never stalls the queue, and never beyond its Crumbs; the
  voucher statement pays the placements and re-issues a refunded voucher still valid at its refund.
  `scripts/crumbs/snapshot.ts` writes the 2027-03-16 snapshot, a draft and not a promise, for the team only; another
  `--at` writes a file named and marked as a rehearsal.

No statement adds another's amounts or holds a line back for the 40% cap on what leaves the fee (§9.4, documents only).

**The files these commands write** carry wallets and amounts (a voucher statement's lines tell bakers' Crumbs). They stay
in the ledger user's 0700 directories on the server, never in the repository or a chat, and are deleted [PROP] once
they are no longer needed: a statement and its detail once the batch they fed is reported (the payout ledger keeps its
lines), a BD's own detail once sent, a Levain package file once applied in the panel, a rehearsal once read; the
2027-03-16 snapshot is kept until the founders decide the airdrop [Q].

```bash
# As the ledger's user, each week, before scripts/payouts/prepare.ts:
IN="--cluster <devnet|mainnet|local> --indexer <indexer.sqlite> --data-dir <LEDGER_DATA_DIR>"
bun scripts/statements/write.ts --program <bd|sponsor-bd|seeder-rebate|vouchers> $IN --out <dir> [--bd <bd-n>]
bun scripts/crumbs/week.ts --week <YYYY-Www> $IN
bun scripts/levain/goals.ts $IN --out <dir>
bun scripts/crumbs/snapshot.ts $IN --out <dir> [--at <ISO time>]
```

## Run, back up, test

```bash
cp services/ledger/.env.example /path/outside/repo/ledger.env   # fill it there, never in the repository
LEDGER_DATA_DIR=/path/outside/repo LEDGER_PRICE_RPC_URL=https://... bun services/ledger/src/main.ts
curl -s http://127.0.0.1:4203/healthz
LEDGER_DATA_DIR=... LEDGER_BACKUP_DIR=... bun services/ledger/src/backup.ts   # the nightly hook
bun test services/ledger
```

**Backups.** Each night every domain file is copied by `VACUUM INTO` under a temporary name, checked by
`PRAGMA integrity_check` and renamed (mode 0600); the record logs verified and their heads in `record-heads.json` and
on the journal; `backup-ok.json` only when all of it holds (a broken log alerts `ledger_records_broken`). After a good
backup, the last 14 day folders are kept, today's included (`BACKUP_KEEP_DAYS`, one number, no variable); the server's
own 30-day backups apply on top. No ledger row is ever deleted but a registry's private fields, erased on a person's
request after a team-signed record (Sprint 32, `src/bd/private.ts`); otherwise only the dated copies are pruned.

The units are `deploy/vps/brot-ledger.service` and `brot-ledger-backup.{service,timer}`, written, not installed (gate
G-server; their headers list the steps). The privacy review of what these files tie to wallets is in the sprint's
session log.

## The team panel's routes (Sprint 33)

Behind `LEDGER_PANEL_TOKEN`, a token of their own that must differ from `LEDGER_ADMIN_TOKEN` (the site's server holds
it as `ADMIN_LEDGER_TOKEN`), under `/internal/v1/panel/`; the overview is asked `?as=<the signed-in wallet>` and cut by
its role (`src/panel/views.ts`)
(`src/panel/`): `GET overview` (the BD, sponsor and KOL registries with who entered each change, the payout batches read
from the payout ledgers opened read-only, the BD wallets changed since the last BD batch, the week's outflows, the
Crumbs fund's closed weeks in totals, and the statements when `LEDGER_INDEXER_PATH` is set); `POST records/<domain>/draft`
(the exact text of the next record), `POST records/<domain>` (a record signed by a wallet on `LEDGER_RECORD_SIGNERS`,
appended through its registry's checks and kept with its signer), `POST requests` and `POST private/<domain>` (a
subject's name, contact, contract reference or logo, by a signed request, kept beside the log), and `POST
vouchers/batch` (the open voucher batch's lines, only for `LEDGER_VOUCHER_AUTHORITY`'s signed request). Writes are
limited to 30 a minute per signer and 240 in all. A BD reads its own statement only: `POST /v1/bd/challenge` then
`POST /v1/bd/statement`, signed by the payout wallet the registry holds for it now (`not_this_bd` otherwise).
