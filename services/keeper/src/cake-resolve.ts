/**
 * Purpose: the Cake duties' resolution (Sprint 47, lane qs; split from cake-duty.ts in Sprint 51's fix round to keep it under 200
 *          lines): `cake_resolve` (a pot's) or `cake_resolve` and `resolve_campaign` (kind 19's) in one transaction; a dry run
 *          counts as a try; spent, a long retry and one alert.
 *          Since Sprint 52 a typed guess's pot claims the radius computed from the public joins (guess-radius.ts).
 * Version: 0.2.0 (Sprint 52: the claim; 0.1.0)
 * Sprint:  47 (lane qs); 51; 52
 */
import type { Address } from "@solana/kit";
import type { Cake } from "@brot/sdk/read";

import type { CakeDutyDeps, CakeReport, CakeTask } from "./cake-duty";
import { cakeResolutionIxs, potResolutionIxs } from "./cake-ix";
import { landSteps } from "./cake-land";
import { isGuessCake } from "./guess-plan";
import { guessClaim } from "./guess-radius";
import type { LandingContext } from "./landing";

/** Reads of a guess pot's joins that may fail before the resolution goes with no claim [PROP]. */
export const CLAIM_TRIES = 3;

/** `cake_resolve` and `resolve_campaign` in one transaction; a dry run counts as a try; spent, a long retry. */
export async function resolve(
  deps: CakeDutyDeps,
  landing: LandingContext,
  of: { campaign: Address; cakeAt: Address; pot: boolean; cake?: Cake },
  run: { nowMs: number; report: CakeReport; alert: CakeTask["alert"] },
) {
  const { campaign, cakeAt, pot } = of;
  const { nowMs, report, alert } = run;
  const key = `resolve:${cakeAt}`;
  if (!deps.memory.mayTry(key, nowMs)) return;
  // Sprint 52: a typed guess claims the radius the public joins give (guess-radius.ts). A read that keeps failing is not waited on
  // for ever: after `CLAIM_TRIES` the resolution is sent with the claim 0, which the program takes as no usable claim (its own median
  // radius starts the pass, and the recounts find the right one), and the person is told.
  let radius = 0n;
  if (pot && of.cake && isGuessCake(of.cake)) {
    try {
      radius = await guessClaim(deps.memory, landing.rpc, { address: campaign, cake: of.cake });
    } catch (error) {
      if (deps.memory.tries(key) < CLAIM_TRIES) {
        report.failed++;
        deps.memory.failed(key, nowMs);
        deps.log("guess-claim", { pot: campaign, detail: error instanceof Error ? error.message : String(error) });
        return;
      }
      alert("guess_pass", `${cakeAt}:claim`, { pot: campaign, stage: "claim_unread", runbook: "guess-pass" });
    }
  }
  const ixs = pot ? await potResolutionIxs(cakeAt, campaign, radius) : await cakeResolutionIxs(cakeAt, campaign);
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
