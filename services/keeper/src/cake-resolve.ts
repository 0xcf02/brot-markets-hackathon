/**
 * Purpose: the Cake duties' resolution (Sprint 47, lane qs; split from cake-duty.ts in Sprint 51's fix round to keep it under 200
 *          lines): `cake_resolve` (a pot's) or `cake_resolve` and `resolve_campaign` (kind 19's) in one transaction; a dry run
 *          counts as a try; spent, a long retry and one alert.
 *          Since Sprint 52 a typed guess's pot claims the radius computed from the public data (guess-radius.ts: each wallet's guess and total stake, the Cake's measure and the pot's counting minimum; Sprint 53, rule CN). A read that fails
 *          has a counter of its own (`claim:<cake>`, never the resolution's): `claim_unread` is alerted after `CLAIM_ALERT_TRIES` failed
 *          reads, but nothing forces the resolution (the limit is 30 days), so the read is retried on the ordinary back-off and the
 *          resolution goes with the claim 0 only after `CLAIM_WAIT_MS` (an hour) of failed reads: the program takes 0 as no usable claim
 *          (its own median starts the pass and the recounts, each carrying the keeper's claim when it can be read, find the right radius in at most `floor(log2(distinct distances)) + 1` passes in all).
 * Version: 0.3.0 (the fix round: the claim's own counter, the hour; 0.2.0, Sprint 52: the claim; 0.1.0)
 * Sprint:  47 (lane qs); 51; 52
 */
import type { Address } from "@solana/kit";
import type { Cake } from "@brot/sdk/read";

import type { CakeDutyDeps, CakeReport, CakeTask } from "./cake-duty";
import { cakeResolutionIxs, potResolutionIxs } from "./cake-ix";
import { landSteps } from "./cake-land";
import { isGuessCake } from "./guess-plan";
import { claimKey, forgetClaim, guessClaim, noteUnread } from "./guess-radius";
import type { LandingContext } from "./landing";

/** Failed reads of a guess pot's entries before `claim_unread` is said [PROP]. */
export const CLAIM_ALERT_TRIES = 3;
/** How long the reads may fail before the resolution is sent with the claim 0 [PROP, decision 4]: one hour. */
export const CLAIM_WAIT_MS = 3_600_000;

/** `cake_resolve` and `resolve_campaign` in one transaction; a dry run counts as a try; spent, a long retry. */
export async function resolve(
  deps: CakeDutyDeps,
  landing: LandingContext,
  of: { campaign: Address; cakeAt: Address; pot: boolean; cake?: Cake; minSlot?: bigint | null },
  run: { nowMs: number; report: CakeReport; alert: CakeTask["alert"] },
) {
  const { campaign, cakeAt, pot } = of;
  const { nowMs, report, alert } = run;
  const key = `resolve:${cakeAt}`;
  if (!deps.memory.mayTry(key, nowMs)) return;
  let radius = 0n;
  const guess = pot && of.cake && isGuessCake(of.cake) ? of.cake : null;
  const opensAt = guess?.content.opensAt ?? 0n;
  if (guess) {
    const own = `claim:${cakeAt}`;
    if (!deps.memory.mayTry(own, nowMs)) return;
    try {
      radius = await guessClaim(deps.memory, landing.rpc, { address: campaign, cake: guess, opensAt, minSlot: of.minSlot });
      deps.memory.done(own);
    } catch (error) {
      const unread = noteUnread(deps.memory, claimKey(campaign, opensAt), nowMs);
      deps.log("guess-claim", { pot: campaign, tries: unread.count, detail: error instanceof Error ? error.message : String(error) });
      const minutes = Math.floor(unread.forMs / 60_000);
      if (unread.count >= CLAIM_ALERT_TRIES)
        alert("guess_pass", `${cakeAt}:claim`, { pot: campaign, stage: "claim_unread", tries: unread.count, minutes, runbook: "guess-pass" });
      if (unread.forMs < CLAIM_WAIT_MS) {
        report.failed++;
        deps.memory.failed(own, nowMs);
        return;
      }
      alert("guess_pass", `${cakeAt}:claim_zero`, { pot: campaign, stage: "claim_zero", tries: unread.count, minutes, runbook: "guess-pass" });
    }
  }
  const ixs = pot ? await potResolutionIxs(cakeAt, campaign, radius) : await cakeResolutionIxs(cakeAt, campaign);
  const landed = await landSteps(landing, "cakeResolve", key, [ixs]);
  if (landed.ok === true) {
    report.resolved++;
    deps.memory.done(key);
    if (guess) forgetClaim(deps.memory, campaign, opensAt);
    return;
  }
  report.failed++;
  if (deps.memory.failed(key, nowMs))
    alert("cake_backstop_near", `${cakeAt}:spent`, { campaign, why: "the resolution's tries are spent" });
  const detail = landed.ok === "wouldSend" ? "a dry run" : landed.detail;
  deps.log("cake-resolve", { campaign, tries: deps.memory.tries(key), detail });
}
