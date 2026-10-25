# services/ledger — the ledger service (Sprint 31)

What the chain cannot give back, kept off-chain (V5-PROGRAM-SPEC 1.0 §9.1, §9.2, §9.4; flows §3.13, §3.14): one SQLite
file per domain (`bun:sqlite`, WAL), each a registered K-05 exception (`K-05-REGISTER.md`), on loopback
(127.0.0.1:4203), under its own identity (`brot-ledger`), with a nightly backup. It holds no key that can move money and
never prepares, signs or sends a payout itself: the payouts are commands a person runs (`scripts/payouts/`), and each
signing file is run, or signed, by a person with the payer's own wallet (A-1).

## Domains

| File | Holds | Built in |
|---|---|---|
| `prices.sqlite` | SOL/USD at a fixed cadence, each row with its source; a person's prices for gaps | Sprint 31 |
| `payouts-bd.sqlite`, `payouts-sponsor-bd.sqlite`, `payouts-seeder-rebate.sqlite`, `payouts-vouchers.sqlite` | One payout ledger per program: batches, lines, fundings, the scan's place | Sprint 31 |
| `bd.sqlite`, `sponsors.sqlite`, `crumbs.sqlite`, `levain.sqlite` | A log of team-signed records (`src/records.ts`), which Sprint 32's engines and Sprint 33's pages fill | The log, Sprint 31 |

Each file carries its own `application_id` and version and a `ledger_meta` naming its domain (and a payout ledger's
program and memo prefix), so none opens as another's, the indexer's file and the referral ledger included.

## The price ledger

`LEDGER_PRICE_SOURCE=chain` reads the sponsored SOL/USD account (`7Avi…HmyE`, the account every join reads) at
`finalized` through `LEDGER_PRICE_RPC_URL` (a credential), decoded by the SDK (owner, layout, full verification, feed);
`hermes` reads Pyth's price service through `LEDGER_HERMES_API_KEY` (a credential); one read every
`LEDGER_PRICE_POLL_MS` (15 s by default, a working value to confirm), kept once per publish time. **Hermes was not
checked live with a key**: the source is built to Pyth's documentation (the key in the `Authorization` header,
`/v2/updates/price/latest` and `/v2/updates/price/<publish_time>`) and tested on a fake. A gap neither source fills is a
person's to add, from a named source (`bun scripts/ledger/price-add.ts`).

**The valuation rule of each use** (`src/prices/valuation.ts`):

- a join is worth the `usd_micros` the program recorded at entry, locked; only a PRICE_MISSING join takes the ledger's
  price nearest its block time within 120 s (the config's `entry_price_max_age`), the latest at or before it first, then
  the earliest after, then a person's; otherwise it is held, never valued at zero (`src/prices/crumbs-fill.ts` fills the
  indexer's Crumbs inputs this way);
- the BD bands and the US$1M of the fixed pay count the month's joins of the BD's creators, each valued as a join;
- the fixed US$1,000 is paid in SOL at the price nearest the statement's cut-off;
- the Levain goals count the creator's joins, each valued as a join.

## The weekly payout pipeline

Generalized from the referral routine: per program a memo prefix (`brot-bd`, `brot-sponsor-bd`, `brot-seeder-rebate`,
`brot-voucher`) and a ledger. Each week, for each program:

1. **Approve.** `prepare --dry-run` reads the program's statement (a JSON file its engine writes, Sprint 32: each wallet
   with what it has earned so far), syncs the ledger with the payer's history, and prints the batch and its **funding**:
   the batch's total plus a small reserve (a network fee per line, a voucher's rent per voucher, the payer's own minimum),
   and what the multisig must send the payer, only what it lacks, under `brot-funding:<program>:<batch>` (Ronaldo,
   2026-10-25). The operations wallet receives only that; the voucher authority only the week's Crumbs fund.
2. **Fund.** The multisig sends it (a Squads proposal the team prepares; Sprint 33's panel).
3. **Prepare.** `prepare` again, once the payer holds what the batch needs (refused before): the ledger's rows and, in
   `--out`, the summary and the signing file. For a transfer program, a Bash file a person runs once where the operations
   wallet signs (it refuses another cluster, another signer and a wallet not funded yet); for the voucher batches, a JSON
   file the voucher authority signs in the panel (`voucher_load` is a stub until Sprint 27, so it cannot be signed yet).
4. **Record.** `record` reads the payer's history and books each line by its memo, and each funding by its own.
5. **Report.** `report` writes the public report: wallets and amounts, the batch's total, the funding asked and received.

No program adds another's amounts up and no command holds a line back for a cap: the 40% cap on what leaves Brot's fee is
a documented rule only (§9.4, Ronaldo, 2026-10-25).

```bash
# As the ledger's user; the RPC URL from a credential file, never on the command line.
PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/prepare.ts --program bd --ledger <dir>/payouts-bd.sqlite \
  --payer <operations wallet> --statement <bd-statement.json> --dry-run [--new-ledger]
PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/prepare.ts --program bd --ledger <dir>/payouts-bd.sqlite \
  --payer <operations wallet> --statement <bd-statement.json> --out <dir> [--new-ledger]
SIGNER=usb://ledger RPC_URL_FILE=<file> bash bd-batch-<n>.sh           # where the operations wallet signs, ONCE
PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/record.ts --program bd --ledger <file> --payer <wallet> [--cancel <n>]
bun scripts/payouts/report.ts --program bd --ledger <file> --batch <n> --out <public file>
```

## Run, back up, test

```bash
cp services/ledger/.env.example /path/outside/repo/ledger.env   # fill it there, never in the repository
LEDGER_DATA_DIR=/path/outside/repo LEDGER_PRICE_RPC_URL=... bun services/ledger/src/main.ts
curl -s http://127.0.0.1:4203/healthz
LEDGER_DATA_DIR=... LEDGER_BACKUP_DIR=... bun services/ledger/src/backup.ts   # the nightly hook
bun test services/ledger
```

The units are `deploy/vps/brot-ledger.service` and `brot-ledger-backup.{service,timer}`, written, not installed (gate
G-server; their headers list the steps). The privacy review of what these files tie to wallets is in the sprint's
session log.
