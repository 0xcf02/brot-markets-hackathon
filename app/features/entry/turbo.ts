/**
 * Purpose: Turbo at entry, as the panel shows it (V5-PROGRAM-SPEC 1.0.5 §5.7; Sprint 28's SDK; Sprint 34): whether the
 *          campaign takes Turbo now (the TURBO switch and a campaign rate above zero), and the live estimate from the
 *          SDK's `turboReturnEstimate` over the campaign's recorded pools and rates: the surcharge, and what the Turbo
 *          returns if the side wins or loses. The estimate does not apply the main pot's viability rule [PROP, as
 *          built in Sprint 28]. Pure.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { FEATURES, turboReturnEstimate, type Campaign, type GlobalConfig } from "@brot/sdk/read";

import { sideOf, type EntrySide } from "./estimate";

/** Whether a join on `c` may carry Turbo: the switch on and the campaign's copied rate above zero. */
export const turboOpen = (c: Campaign, config: GlobalConfig): boolean =>
  (config.switches.featuresEnabled & FEATURES.turbo) !== 0 && c.turboSurchargeBps > 0;

export type TurboView = { turbo: bigint; ifWins: bigint; ifLoses: bigint };

/** The estimate for `amount` on `side`, or `null` when there is none (a zero surcharge, an amount out of range). */
export function turboView(c: Campaign, side: EntrySide, amount: bigint): TurboView | null {
  try {
    const pools = {
      poolYes: c.poolYes,
      poolNo: c.poolNo,
      turboYes: c.turboYes,
      turboNo: c.turboNo,
      turboSurchargeBps: c.turboSurchargeBps,
      turboFeeBps: c.turboFeeBps,
    };
    const view = turboReturnEstimate(pools, sideOf(side), amount);
    return view.turbo > 0n ? view : null;
  } catch {
    return null;
  }
}
