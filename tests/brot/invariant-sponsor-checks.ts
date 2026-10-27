/**
 * Purpose: I17, the randomized test's check of the added prizes (V5-PROGRAM-SPEC 1.0.5 section 8, Sprint 26): the
 *          campaign's sponsor fields as the model holds them (both parts in, both returns out, the third-party count,
 *          the prizes still open), at most three third parties, no judge holding a prize, and each settled prize paid
 *          back by the rule. Split out of invariant-sponsors.ts.
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes)
 */
import type { Harness } from "./invariant-harness";
import type { ModelCampaign } from "./invariant-model";
import { livePrizes, prizesOf, returnOf, sum, thirdParties } from "./invariant-sponsors";
import type { ChainView } from "./invariant-view";

/** I17: the campaign's sponsor fields are the model's; at most three third parties; no judge holds a prize; a Split
 * gives back no pot part and Brot's part comes back only on a void or the house's own cancel. */
const i17 = (c: ModelCampaign, v: ChainView, h: Harness): string | null => {
  const prizes = prizesOf(c);
  if (thirdParties(c).length > 3) return `${thirdParties(c).length} third-party prizes`;
  const judges = new Set([h.admin.address, ...h.team.map((k) => k.address)] as string[]);
  if (prizes.some((p) => judges.has(p.sponsor))) return "a judge holds a prize";
  for (const p of prizes.filter((x) => x.settled)) {
    const rule = returnOf(c, p);
    if (p.backPot !== rule.pot || p.backBrot !== rule.brot) return `prize of ${p.sponsor} came back off the rule`;
  }
  if (!v.campaign) return livePrizes(c).length === 0 ? null : "closed with a prize open";
  const want = {
    sponsor_prize_lamports: c.sponsorPot,
    sponsor_brot_lamports: c.sponsorBrot,
    sponsor_prize_returned: sum(prizes.map((p) => p.backPot)),
    sponsor_brot_returned: sum(prizes.map((p) => p.backBrot)),
    sponsors_count: thirdParties(c).length,
    sponsors_open: livePrizes(c).length,
  };
  for (const [field, value] of Object.entries(want)) {
    if (BigInt(v.campaign[field]) !== BigInt(value)) return `${field} ${v.campaign[field]}, the model ${value}`;
  }
  return null;
};
export const SPONSOR_CHECKS: [number, typeof i17][] = [[17, i17]];
