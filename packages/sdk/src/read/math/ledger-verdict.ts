/**
 * Purpose: an R3 Cake's result as `cake_resolve` computes it, from the Cake alone (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4 and 8.3; Sprint 55):
 *          in `outcome::judge`'s order, the 30-day backstop (`MissedWindow`), then the one measure a ledger Cake waits for (its baseline is written
 *          at birth): lapsed is `MissedWindow` (a house failure: everything back, the fee included), inside its window not yet; then the posted
 *          totals' answer (`ledgerDecide`), YES (answer bit 1) or NO (2), an overflow `UnreadableAccount`. Mirrors outcome.rs `judge` on a ledger
 *          subject through ledger_outcome.rs; tests/sdk/ledger-parity.test.ts holds it to the binary.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 */
import { VoidReason } from "../../idl/generated/types";
import { ledgerDecide } from "../ledger-outcome";
import { beforeWinners } from "./pot-verdicts-counters";
import { voided, winners, type Judged, type PotJudged } from "./pot-verdicts-base";

/** A kind 19 Cake on the ledger at `now`, in epoch `epoch` (read by the shared lapse of a Cake's measure; a ledger Cake's does not depend on it). */
export function ledgerCakeVerdict(cake: Judged, now: bigint, epoch: bigint): PotJudged {
  const early = beforeWinners(cake, now, epoch);
  if (early !== null) return early;
  const yes = ledgerDecide(cake);
  return yes === null ? voided(VoidReason.UnreadableAccount) : winners(yes ? 1 : 2);
}
