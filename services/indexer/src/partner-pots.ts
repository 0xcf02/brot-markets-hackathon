/**
 * Purpose: a partner's pots in the partner report (BR-30; QUESTION-FORMATS-SPEC 1.0.5 section 7.9 rule 6; Sprint 51, lane qs,
 *          carried from Sprint 50's open items: "the partner report does not count pots"), beside its campaigns
 *          (partner-report.ts): for each pot a partner names (`pots: [{ pot, opening }]`, the pot's address and which opening
 *          of it), how it ended, how much was entered on each answer in the question's own order, its entries and distinct
 *          wallets, and per partner the pots found, their entries, the wallets across them and the volume (SOL; USDC apart).
 *          A house demonstration, and a house pot the indexer cannot tell is not one (`house_demo` not 0), is not found: it is
 *          in no partner figure. No address of a baker leaves this function. The partners file names a campaign by an id and
 *          an opening time and has no field for a pot yet (`packages/sdk/src/schemas/partners.ts`, lane qw's: asked in
 *          `~/.cache/bt-orch/orch/s51-qs-needs-from-qw.txt`), so until it does the report reads `pots` off a partner only when
 *          one carries it, and a file without any changes nothing.
 *          Sprint 52: the field's shape, for lane qw's schema (`~/.cache/bt-orch/orch/s52-qs-routes.txt`, item 1): on a partner,
 *          `pots?: { pot: <base58 address of the pot>, opening: <positive integer> }[]`, at most 50, no (pot, opening) twice across
 *          the file, `.strict()`. This function reads exactly that and nothing else, so the schema may land with no change here.
 * Version: 0.1.1 (Sprint 52: the field's shape written down; 0.1.0)
 * Sprint:  51 (lane qs); 52
 */
import { hasPots } from "./api/pots";
import type { Store } from "./db/store";

export type PotRef = { pot: string; opening: number };
export type PartnerWithPots = { partner: string; pots?: readonly PotRef[] | null };

export type PotFigures = {
  partner: string;
  pot: string;
  opening: number;
  /** The indexer's file holds this opening and it is not a demonstration. */
  found: boolean;
  phase: string | null;
  settleMode: string | null;
  voidReason: string | null;
  currency: string | null;
  /** Entered on each answer, in the question's own order, never sorted by money. */
  pools: string[];
  entries: number;
  wallets: number;
};

export type PotTotals = {
  partner: string;
  pots: number;
  found: number;
  entries: number;
  wallets: number;
  volume: string;
  volume_usdc: string;
};

type Row = {
  phase: string;
  settle_mode: string | null;
  void_reason: string | null;
  currency: string;
  house_demo: number | null;
  pools: string;
};

export function partnerPotFigures(store: Store, partners: readonly PartnerWithPots[]) {
  const [figures, totals] = [[] as PotFigures[], [] as PotTotals[]];
  const present = hasPots(store.db);
  const find = present
    ? store.db.query(
        "SELECT phase, settle_mode, void_reason, currency, house_demo, pools FROM pots WHERE pot = ? AND opening = ?",
      )
    : null;
  const bakers = present ? store.db.query("SELECT baker, joins FROM pot_entries WHERE pot = ? AND opening = ?") : null;
  for (const p of partners) {
    if (!p.pots || p.pots.length === 0) continue;
    const everyone = new Set<string>();
    const t: PotTotals = {
      partner: p.partner,
      pots: p.pots.length,
      found: 0,
      entries: 0,
      wallets: 0,
      volume: "0",
      volume_usdc: "0",
    };
    let [sol, usdc] = [0n, 0n];
    for (const ref of p.pots) {
      const row = (find?.get(ref.pot, ref.opening) ?? null) as Row | null;
      const counted = row !== null && row.house_demo === 0;
      const list = counted ? (bakers!.all(ref.pot, ref.opening) as { baker: string; joins: number }[]) : [];
      const pools = counted ? (JSON.parse(row.pools) as string[]) : [];
      const here = new Set(list.map((e) => e.baker));
      for (const b of here) everyone.add(b);
      const volume = pools.reduce((n, v) => n + BigInt(v), 0n);
      if (counted)
        [sol, usdc, t.found] = [
          sol + (row.currency === "Usdc" ? 0n : volume),
          usdc + (row.currency === "Usdc" ? volume : 0n),
          t.found + 1,
        ];
      t.entries += list.reduce((n, e) => n + e.joins, 0);
      figures.push({
        ...{ partner: p.partner, pot: ref.pot, opening: ref.opening, found: counted },
        ...{ phase: counted ? row.phase : null, settleMode: counted ? row.settle_mode : null },
        ...{ voidReason: counted ? row.void_reason : null, currency: counted ? row.currency : null },
        ...{ pools, entries: list.reduce((n, e) => n + e.joins, 0), wallets: here.size },
      });
    }
    totals.push({ ...t, wallets: everyone.size, volume: sol.toString(), volume_usdc: usdc.toString() });
  }
  return { figures, totals };
}
