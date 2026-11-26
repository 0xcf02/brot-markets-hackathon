/**
 * Purpose: the Cake duties' resolution (Sprint 47, lane qs; split from cake-duty.ts in Sprint 51's fix round to keep it under 200
 *          lines): `cake_resolve` (a pot's) or `cake_resolve` and `resolve_campaign` (kind 19's) in one transaction; a dry run
 *          counts as a try; spent, a long retry and one alert.
 * Version: 0.1.0
 * Sprint:  47 (lane qs); 51
 */
import type { Address } from "@solana/kit";

import type { CakeDutyDeps, CakeReport, CakeTask } from "./cake-duty";
import { cakeResolutionIxs, potResolutionIxs } from "./cake-ix";
import { landSteps } from "./cake-land";
import type { LandingContext } from "./landing";

/** `cake_resolve` and `resolve_campaign` in one transaction; a dry run counts as a try; spent, a long retry. */
export async function resolve(
  deps: CakeDutyDeps,
  landing: LandingContext,
  of: { campaign: Address; cakeAt: Address; pot: boolean },
  run: { nowMs: number; report: CakeReport; alert: CakeTask["alert"] },
) {
  const { campaign, cakeAt, pot } = of;
  const { nowMs, report, alert } = run;
  const key = `resolve:${cakeAt}`;
  if (!deps.memory.mayTry(key, nowMs)) return;
  const ixs = pot ? await potResolutionIxs(cakeAt, campaign) : await cakeResolutionIxs(cakeAt, campaign);
  const landed = await landSteps(landing, "cakeResolve", key, [ixs]);
  if (landed.ok === true) {
    report.resolved++;
    deps.memory.done(key);
    return;
  }
  report.failed++;
  if (deps.memory.failed(key, nowMs))
    alert("cake_backstop_near", `${cakeAt}:spent`, { campaign, why: "the resolution's tries are spent" });
  const detail = landed.ok === "wouldSend" ? "a dry run" : landed.detail;
  deps.log("cake-resolve", { campaign, tries: deps.memory.tries(key), detail });
}
