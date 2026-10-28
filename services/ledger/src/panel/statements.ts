/**
 * Purpose: the statements the team panel shows (Sprint 33), computed the way the statement commands compute them
 *          (scripts/statements/common.ts): one read transaction of the indexer's file, its place and the config's price
 *          limits read inside it, a PRICE_MISSING join valued only once older than the settle window. For the team:
 *          each BD's months with their counted volume and band (bd/statement.ts), what each payout wallet has earned
 *          per program (the BD commissions, the sponsor's BD, the seeders' rebate), and the Levain goals (each KOL's
 *          progress and the level-up packages for `credits_set`, levain/goals.ts). For one BD (`bdOwnStatement`): only
 *          what bd/statement.ts's `forBd` lets it see, never another BD's line. Refused while the indexer's file is
 *          incomplete (`not_ready`) or absent (`off`), never a partial answer. Reads only, but for freezing values.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { bdRegistryOf } from "../bd/registry";
import { sponsorBdStatement } from "../bd/sponsor-bd";
import { sponsorRegistryOf } from "../bd/sponsors";
import { bdStatement, forBd } from "../bd/statement";
import { levainGoals } from "../levain/goals";
import type { EarnedFile } from "../payouts/earned";
import { settledAt } from "../prices/frozen";
import type { ValuationParams } from "../prices/valuation";
import { seederRebateStatement } from "../seeders/rebate";
import * as F from "../statements/facts";
import type { Store } from "../store";

export type StatementInputs = { indexer: F.IndexerFile; prices: Store; bd: Store; sponsors: Store };
type Snapshot = { asOf: F.AsOf; params: ValuationParams };

const snapshot = <T>(i: StatementInputs, work: (s: Snapshot) => T): T =>
  i.indexer.db.transaction(() => {
    const asOf = F.asOfIndexer(i.indexer);
    return work({ asOf, params: settledAt(F.priceLimitsOf(i.indexer, asOf), asOf.chainTime) });
  })();

/** A statement's earned file as the panel shows it: each wallet's total, never its detail. */
const totals = (file: EarnedFile) =>
  file.lines.map((l) => ({ wallet: l.wallet, lamports: l.earned, usdc: l.earned_usdc ?? "0" }));

/** The team's view, or why there is none. */
export function teamStatements(i: StatementInputs | null) {
  if (i === null) return { state: "off" as const };
  try {
    return snapshot(i, (s) => {
      const base = { indexer: i.indexer, asOf: s.asOf };
      const registry = bdRegistryOf(i.bd);
      const bd = bdStatement({ ...base, prices: i.prices, params: s.params, registry });
      const sponsorBd = sponsorBdStatement({ ...base, bds: registry, sponsors: sponsorRegistryOf(i.sponsors) });
      const rebate = seederRebateStatement(base);
      const goals = levainGoals({ ...base, prices: i.prices, params: s.params, bds: registry });
      return {
        state: "ok" as const,
        as_of_slot: s.asOf.slot.toString(),
        chain_time: s.asOf.chainTime,
        bd_months: bd.months,
        bd_held: bd.held.length,
        earned: {
          bd: totals(bd.file),
          "sponsor-bd": totals(sponsorBd.file),
          "seeder-rebate": totals(rebate.file),
        },
        levain: { packages: goals.packages, progress: goals.progress },
      };
    });
  } catch (caught) {
    if (caught instanceof F.NotComplete) return { state: "not_ready" as const };
    throw caught;
  }
}

/** One BD's own statement detail (`forBd`), or null when the indexer's file cannot answer now. */
export function bdOwnStatement(i: StatementInputs, id: string) {
  try {
    return snapshot(i, (s) => {
      const registry = bdRegistryOf(i.bd);
      const b = bdStatement({ indexer: i.indexer, asOf: s.asOf, prices: i.prices, params: s.params, registry });
      return { bd: id, as_of_slot: s.asOf.slot.toString(), ...forBd(b, id) };
    });
  } catch (caught) {
    if (caught instanceof F.NotComplete) return null;
    throw caught;
  }
}
