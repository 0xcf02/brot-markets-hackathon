/**
 * Purpose: the pot's own class table of void reasons (QUESTION-FORMATS-SPEC 1.0.5 section 3.4, "The pot has its own class
 *          table"; programs/brot-markets/src/math/pot_void.rs): who caused a pot's void, so who gets the opening fee. A
 *          house failure returns everything, the opening fee included; an outside cause leaves it with Brot. One reason,
 *          one class: `StaleFeed` is a house failure in a pot, where today's table (./void.ts) leaves it to P-1's byte.
 *          And the relabel rule (section 7.10, decision 13): no outside cause over a stored house failure
 *          (`HouseFailureRelabel`, 6377), by a team key or by the admin. tests/sdk/contract-pot-open.test.ts pins both
 *          bodies to the Rust source.
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot in the SDK)
 */
import { refuse } from "../errors";
import { VoidReason } from "../constants";
import type { VoidClass } from "./void";

/** `pot_void_class`: the class of a pot's stored reason; `null` for `None`, and for the pool-price reasons no pot records. */
export function potVoidClass(reason: VoidReason): VoidClass | null {
  switch (reason) {
    case VoidReason.MissedWindow:
    case VoidReason.TeamHouseFailure:
    case VoidReason.StaleFeed:
    case VoidReason.ExponentChanged:
      return "HouseFailure";
    case VoidReason.UnreadableAccount:
    case VoidReason.TeamOutsideCause:
    case VoidReason.CreatorCancelled:
      return "OutsideCause";
    default:
      return null;
  }
}

/** `relabel_allowed`: any pair passes but an outside cause over a stored house failure. */
export function potRelabelAllowed(stored: VoidReason, signed: VoidReason): void {
  if (potVoidClass(stored) === "HouseFailure" && signed === VoidReason.TeamOutsideCause) refuse("HouseFailureRelabel");
}
