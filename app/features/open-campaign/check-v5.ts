/**
 * Purpose: what the creation box adds for v5 to its own stops (Sprint 34), pure: a team key or the admin is turned away
 *          (team keys open house campaigns in the team panel; the admin opens none: `TeamKeyOpensHouse`,
 *          `AdminOpensNoCampaign`); a question that already has a campaign points to it (`DuplicateQuestion`, spec
 *          §5.9); an opening with a Levain credit needs the wallet's record, a credit of the chosen tier and the CREDITS
 *          switch (`NoCredit`, `CreditsExpired`, `FeatureDisabled`); and the duration from the program's minimum (15
 *          minutes by default) with a minute for the transaction to land. The program checks all of it again.
 * Version: 0.1.1 (Sprint 37b: the USDC and CO_CREATORS switches)
 * Sprint:  34 (the site for v5); 37b
 */
import { FEATURES, isTeamKey, Tier, type GlobalConfig, type OpeningCredits } from "@brot/sdk/read";

import { issue, type Issue } from "./check-issues";
import { ISSUES_V5 } from "./copy-v5";
import type { Draft } from "./draft";
import { coCreatorsOn, usdcOn } from "../usdc/switches";

/** The seconds a signed opening may take to land: a deadline nearer than the minimum plus this is refused early. */
export const SIGN_MARGIN_SECONDS = 60n;

/** A campaign that already asks this question (its marker's campaign), for the box to point to. */
export type Duplicate = { address: string; id: bigint };

/** The credits of `tier` the record holds now: 0 for no record, an expired one, or a tier with none. */
export function creditsOf(credits: OpeningCredits | null, tier: Tier | null, now: bigint): number {
  if (!credits || tier === null || tier === Tier.None || now >= credits.expiresAt) return 0;
  return tier === Tier.Loaf ? credits.loaf : tier === Tier.Batch ? credits.batch : credits.bakery;
}

export function v5Issues(a: {
  draft: Draft;
  config: GlobalConfig;
  wallet: string | null;
  now: bigint;
  tier: Tier | null;
  deadlineAt: bigint | null;
  duplicate: Duplicate | null;
  credits: OpeningCredits | null;
}): Issue[] {
  const out: Issue[] = [];
  if (a.wallet !== null && a.wallet === a.config.admin) out.push(issue("box", "block", ISSUES_V5.admin));
  else if (a.wallet !== null && isTeamKey(a.config, a.wallet)) out.push(issue("box", "block", ISSUES_V5.teamKey));
  if (a.duplicate) out.push(issue("box", "block", ISSUES_V5.duplicate));
  if (a.draft.credit) {
    if ((a.config.switches.featuresEnabled & FEATURES.credits) === 0) out.push(issue("usd", "block", ISSUES_V5.creditsOff));
    else if (a.wallet !== null && creditsOf(a.credits, a.tier, a.now) === 0)
      out.push(issue("usd", "block", a.credits && a.now >= a.credits.expiresAt ? ISSUES_V5.creditsExpired : ISSUES_V5.noCredit));
  }
  // Sprint 37b: a currency or a co-creator whose switch is off (hidden, so only a stale draft) stops here too.
  if (a.draft.currency === "usdc" && !usdcOn(a.config)) out.push(issue("usd", "block", ISSUES_V5.usdcOff));
  if (a.draft.coCreator !== null && !coCreatorsOn(a.config)) out.push(issue("usd", "block", ISSUES_V5.coCreatorsOff));
  const floor = BigInt(a.config.schedule.minDurationSecs) + SIGN_MARGIN_SECONDS;
  if (a.deadlineAt !== null && a.deadlineAt - a.now < floor) out.push(issue("deadline", "refuse", ISSUES_V5.tooSoon));
  return out;
}
