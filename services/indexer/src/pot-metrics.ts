/**
 * Purpose: the pots in the metrics (QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 7.9, rule 6; Sprint 50, lane qs, the fix
 *          round [ORCH 2026-11-25, C; Ronaldo: paid and credit pots enter the metrics]), as one additive block
 *          (`pots`) in the KPIs and in the team's metrics, read from the `pots` table: how many openings (by Brot's own
 *          opener or by others, paid ones by UTC month, the N of P2 section 5.2), their volume (every answer's pool, late
 *          joins included) in SOL, USDC apart, how they ended, the fees Brot collected (the fee, the Turbo fee and the
 *          opening fee it kept) and the wallets that entered. A house demonstration, and a house pot the indexer cannot
 *          tell is not one (`house_demo` not 0: "maybe"), is left out of every figure but `books`, Brot's own books, which
 *          keep every pot's fees. The block is absent while the file holds no pot (an existing answer is unchanged).
 *          NOT COUNTED YET, each needing its own change: the partner report (a partner's campaign is named by an id and
 *          an opening time in content/partners.json; a pot has neither), the team panel's pending fees (the SDK has no
 *          mirror of a pot's snapshot for an open pot; a finalized pot's fee is in `books`), and the ledger's counted volume
 *          and the seeders' rebate (the ledger reads the `entries` table, which a pot never writes).
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { hasPots } from "./api/pots";
import type { Store } from "./db/store";

export type PotMetrics = {
  openings: { total: number; by_house: number; by_others: number; paid_by_month: { month: string; paid: number }[] };
  /** Entered, SOL only; USDC units apart. */
  volume: string;
  volume_usdc: string;
  ended: { split: number; one_sided: number; nobody_right: number; refunded: number };
  fees: { collected: string; collected_usdc: string };
  wallets: number;
  /** Brot's books: every pot's fees collected, the demonstrations' included. */
  books: { fees_collected: string; fees_collected_usdc: string; demonstrations: number };
};

type Row = {
  pot: string;
  opening: number;
  origin: string;
  currency: string;
  house_demo: number | null;
  opens_at: number;
  settle_mode: string | null;
  pools: string;
  detail: string;
};

const sum = (list: readonly (string | null | undefined)[]) => list.reduce((n, v) => n + BigInt(v ?? "0"), 0n);

/** One pot's fees collected (the fee, the Turbo fee, the opening fee kept) from its stored detail. */
function feesOf(row: Row): bigint {
  const s = (JSON.parse(row.detail) as { settled?: Record<string, string | null> }).settled ?? {};
  return sum([s.fee_collected, s.turbo_fee_collected, s.opening_fee_kept]);
}

/** The pots' block for `store`, or `null` while it holds none. */
export function potMetrics(store: Store): PotMetrics | null {
  if (!hasPots(store.db)) return null;
  const rows = store.db
    .query("SELECT pot, opening, origin, currency, house_demo, opens_at, settle_mode, pools, detail FROM pots")
    .all() as Row[];
  if (rows.length === 0) return null;
  const counted = rows.filter((r) => r.house_demo === 0);
  const [sol, usdc] = [counted.filter((r) => r.currency !== "Usdc"), counted.filter((r) => r.currency === "Usdc")];
  const months = new Map<string, number>();
  for (const r of counted)
    if (r.origin === "Paid") {
      const month = new Date(r.opens_at * 1_000).toISOString().slice(0, 7);
      months.set(month, (months.get(month) ?? 0) + 1);
    }
  const wallets = store.db
    .query(
      `SELECT COUNT(DISTINCT e.baker) AS n FROM pot_entries e JOIN pots p ON p.pot = e.pot AND p.opening = e.opening
       WHERE p.house_demo = 0`,
    )
    .get() as { n: number };
  const volume = (list: Row[]) => list.reduce((n, r) => n + sum(JSON.parse(r.pools) as string[]), 0n);
  const fees = (list: Row[]) => list.reduce((n, r) => n + feesOf(r), 0n);
  const ended = (mode: string) => counted.filter((r) => r.settle_mode === mode).length;
  const all = (currency: (c: string) => boolean) => rows.filter((r) => currency(r.currency));
  return {
    openings: {
      total: counted.length,
      by_house: counted.filter((r) => r.origin === "House").length,
      by_others: counted.filter((r) => r.origin !== "House").length,
      paid_by_month: [...months].sort().map(([month, paid]) => ({ month, paid })),
    },
    volume: volume(sol).toString(),
    volume_usdc: volume(usdc).toString(),
    ended: {
      split: ended("Split"),
      one_sided: ended("OneSided"),
      nobody_right: ended("NobodyRight"),
      refunded: ended("Refund"),
    },
    fees: { collected: fees(sol).toString(), collected_usdc: fees(usdc).toString() },
    wallets: wallets.n,
    books: {
      fees_collected: fees(all((c) => c !== "Usdc")).toString(),
      fees_collected_usdc: fees(all((c) => c === "Usdc")).toString(),
      demonstrations: rows.length - counted.length,
    },
  };
}

/** `{ pots }` for a response, or nothing while the file holds none. */
export const potsApart = (store: Store): { pots?: PotMetrics } => {
  const pots = potMetrics(store);
  return pots === null ? {} : { pots };
};
