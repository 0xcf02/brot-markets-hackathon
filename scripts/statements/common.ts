/**
 * Purpose: what the statement, Crumbs and Levain commands share (Sprint 32), beside the payout commands'
 *          (scripts/payouts/common.ts, whose flags and file rules they reuse): the files they read, the indexer's file
 *          (`--indexer`, read-only, refused when incomplete or built from another cluster than `--cluster` names, the
 *          second review) and the ledger service's data directory (`--data-dir`: its price ledger, where each
 *          PRICE_MISSING join's value is frozen at its first use once older than the settle window, its BD and sponsor
 *          registries and its Crumbs ledger, each opened as its own domain, read-only unless a command writes it);
 *          `snapshot`, which runs a statement inside one read transaction of the indexer's file, with its place (the
 *          slot, chain time and cluster) and the config's price limits (the last `ConfigChanged`) read in it, so no row
 *          the ingest writes meanwhile mixes in (the review); the files they write, each new with mode 0600 in a 0700
 *          directory, none overwritten; and how a command ends: its output on stdout, a refusal by its name and message
 *          (none carries a URL or a key), any other failure by its name only, exit status 1. They read no RPC, hold no
 *          key and sign nothing.
 * Version: 0.2.0 (the second review: `--cluster`, the settle window; 0.1.0, one snapshot, frozen values)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import { BD, CRUMBS, fileOf, PRICES, SPONSORS } from "../../services/ledger/src/domains";
import { settledAt } from "../../services/ledger/src/prices/frozen";
import type { ValuationParams } from "../../services/ledger/src/prices/valuation";
import * as F from "../../services/ledger/src/statements/facts";
import { openDomain } from "../../services/ledger/src/store";
import { existing, need, UsageError, writeNew, type Flags } from "../payouts/common";

export { existing, need, parseFlags, UsageError, writeNew, type Env, type Flags } from "../payouts/common";

/** The flags every statement command takes, besides its own. */
export const INPUT_FLAGS = ["indexer", "data-dir", "cluster"] as const;

/** The cluster `--cluster` names: the indexer's file must have been built from it (facts.ts's `openIndexer`). */
function clusterOf(flags: Flags): F.Cluster {
  const cluster = need(flags, "cluster");
  if (cluster !== "devnet" && cluster !== "mainnet" && cluster !== "local")
    throw new UsageError("--cluster is devnet, mainnet or local");
  return cluster;
}

/** The inputs every statement reads; `writeCrumbs` opens the Crumbs ledger for writing (a week's close). */
export function openInputs(flags: Flags, o: { writeCrumbs?: boolean } = {}) {
  const cluster = clusterOf(flags);
  const dataDir = need(flags, "data-dir");
  const at = (file: string) => {
    const path = fileOf(dataDir, file);
    if (!existsSync(path)) throw new UsageError(`--data-dir holds no ${file}`);
    return path;
  };
  const opened: { close(): void }[] = [];
  const keep = <T extends { close(): void }>(store: T): T => (opened.push(store), store);
  try {
    const indexer = keep(F.openIndexer(existing(flags, "indexer"), cluster));
    // Each ledger file bound to the same cluster (the third review): a devnet run never writes a mainnet data dir.
    const prices = keep(openDomain(at("prices.sqlite"), PRICES, { cluster }));
    const bd = keep(openDomain(at("bd.sqlite"), BD, { readonly: true, cluster }));
    const sponsors = keep(openDomain(at("sponsors.sqlite"), SPONSORS, { readonly: true, cluster }));
    const crumbs = keep(openDomain(at("crumbs.sqlite"), CRUMBS, { readonly: o.writeCrumbs !== true, cluster }));
    /**
     * Runs `work` in one read transaction of the indexer's file, its place and price limits read inside it; a
     * PRICE_MISSING join is valued and frozen only once older than the settle window (prices/frozen.ts).
     */
    const snapshot = <T>(work: (s: { asOf: F.AsOf; params: ValuationParams }) => T): T =>
      indexer.db.transaction(() => {
        const asOf = F.asOfIndexer(indexer);
        return work({ asOf, params: settledAt(F.priceLimitsOf(indexer, asOf), asOf.chainTime) });
      })();
    return { indexer, prices, bd, sponsors, crumbs, snapshot, close: () => opened.forEach((s) => s.close()) };
  } catch (caught) {
    opened.forEach((s) => s.close());
    throw caught;
  }
}

/** Writes each file new (mode 0600) in `out` (0700), after checking none is there; returns their paths. */
export function writeFiles(out: string, files: readonly { name: string; text: string }[]): string[] {
  mkdirSync(out, { recursive: true, mode: 0o700 });
  for (const f of files)
    if (existsSync(join(out, f.name)))
      throw new UsageError(`--out already holds ${f.name}: move it away, nothing written`);
  return files.map((f) => (writeNew(join(out, f.name), f.text), join(out, f.name)));
}

/** JSON with bigints as decimal strings, two-space indented, ending in a newline. */
export const jsonText = (value: unknown) =>
  `${JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2)}\n`;

const TOLD = new Set([
  ...["UsageError", "NotComplete", "WeekRefused", "CalendarRefused", "StoreRefused", "LedgerRefused"],
  ...["RecordRefused", "PrivateRefused", "StatementRefused", "RangeError", "ClusterRefused"],
]);

/** Prints the command's output; on a failure, its name (and message for a refusal), with exit status 1. */
export async function runCommand(work: () => Promise<string>): Promise<void> {
  try {
    process.stdout.write(await work());
  } catch (caught) {
    const error = caught instanceof Error ? caught : new Error("unknown failure");
    console.error(TOLD.has(error.name) ? `${error.name}: ${error.message}` : `failed: ${error.name}`);
    process.exit(1);
  }
}
