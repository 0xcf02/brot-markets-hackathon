/**
 * Purpose: closing one week of the Crumbs fund (Sprint 32; spec 1.0 §9.3; services/ledger/src/crumbs/week.ts), run
 *          on the server as the ledger's user once the week is over, before the voucher statement
 *          (`scripts/statements/write.ts --program vouchers`): the week's fee base sets its cap (10%), and the queued
 *          redemptions are placed in it oldest first, by 1,000-Crumb units, at the price ledger's SOL/USD at the week's
 *          end, written once to the Crumbs ledger, all of it from one read transaction of the indexer's file. Refused,
 *          writing nothing, before the week is over in the indexer's chain time, for a week closed already or earlier
 *          than the last one, or without a usable price at its end; a fee that cannot be counted is left out of the
 *          base and named in the week's row. Its summary gives totals only, never a wallet: a redemption tells a
 *          wallet's Crumbs. Reads no RPC, holds no key and signs nothing.
 * Version: 0.1.0 (the review: one snapshot; placements by unit; the fees left out)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 *
 * Run: bun scripts/crumbs/week.ts --week <YYYY-Www> --cluster <devnet|mainnet|local> --indexer <indexer.sqlite> \
 *        --data-dir <the ledger's data directory>
 */
import { closeWeek } from "../../services/ledger/src/crumbs/week";
import { solOf } from "../../services/ledger/src/payouts/programs";
import * as C from "../statements/common";

export async function weekCommand(argv: readonly string[], now = () => Math.floor(Date.now() / 1_000)) {
  const flags = C.parseFlags(argv, ["week", ...C.INPUT_FLAGS], []);
  const week = C.need(flags, "week");
  const i = C.openInputs(flags, { writeCrumbs: true });
  try {
    const { w, slot } = i.snapshot((s) => ({
      w: closeWeek({ ...{ indexer: i.indexer, prices: i.prices, crumbs: i.crumbs }, ...s, week, now: now() }),
      slot: s.asOf.slot,
    }));
    return [
      `Week ${w.week} closed as of slot ${slot}.`,
      `Fee base ${solOf(w.feeBase)} SOL; the fund's cap (10%) ${solOf(w.cap)} SOL; used ${solOf(w.used)} SOL.`,
      ...(w.leftOut.length > 0 ? [`Fees left out of the base: ${w.leftOut.length} (named in the week's row).`] : []),
      `Price: ${w.price.price} × 10^${w.price.exponent} USD per SOL, published ${w.price.publishTime} (${w.price.rule}).`,
      `Placements: ${w.placed.length}; redemptions still queued for a later week: ${w.waiting}.`,
      "",
    ].join("\n");
  } finally {
    i.close();
  }
}

if (import.meta.main) await C.runCommand(() => weekCommand(process.argv.slice(2)));
