/**
 * Purpose: the side an entry backs, as the signed-bytes summary names it (QUESTION-FORMATS-SPEC 1.0.3 section 14; the
 *          fix round's item 6): YES or NO, but on kind 19 its answer's name from its Cake on chain (the context's
 *          `cakes`, which the join's preparation reads), or "the first answer" or "the second answer" when the Cake is
 *          not in hand. Never YES or NO on kind 19.
 * Version: 0.1.0
 * Sprint:  47 (lane qw, the fix round)
 */
import type { Cake } from "../idl/generated/accounts";
import type { Campaign } from "../read/accounts";
import { viewCake } from "../read/cake";
import { cakeAnswerNames } from "../read/cake-names";
import { ReaderKind, Side } from "../read/constants";

type Ctx = { campaigns?: ReadonlyMap<string, Campaign>; cakes?: ReadonlyMap<string, Cake> };

/** The side's words: kind 19's name when `withSide` set it, else YES or NO, else the raw byte. */
export const sideWord = (d: Record<string, any>): string =>
  d.sideText ?? Side[d.side]?.toUpperCase() ?? `side byte ${d.side}`;

/** `d`, with `sideText` when it is an entry on a kind 19 campaign the context holds. */
export function withSide(d: Record<string, any>, ctx: Ctx, accounts: Record<string, { address: string }>) {
  const campaign = accounts.campaign ? ctx.campaigns?.get(accounts.campaign.address) : undefined;
  if ((d.side !== Side.Yes && d.side !== Side.No) || campaign?.kind !== ReaderKind.CakeAnswer) return d;
  const names = cakeAnswerNames(ctx.cakes?.get(campaign.metricAccount));
  const nth = d.side === Side.Yes ? "first" : "second";
  const name = names ? `"${d.side === Side.Yes ? names.yes : names.no}" (the question's ${nth} answer)` : null;
  return { ...d, sideText: name ?? `the question's ${nth} answer (its name is on the campaign's page)` };
}

/** The context's `cakes` for a join on `campaign`: its Cake when it is kind 19 and `metric` reads as one. */
export function cakesFor(
  campaign: Pick<Campaign, "kind" | "metricAccount">,
  metric: { owner: string; data: Uint8Array } | null,
): ReadonlyMap<string, Cake> | undefined {
  if (campaign.kind !== ReaderKind.CakeAnswer || !metric) return undefined;
  try {
    return new Map([[campaign.metricAccount as string, viewCake(metric)]]);
  } catch {
    return undefined;
  }
}
