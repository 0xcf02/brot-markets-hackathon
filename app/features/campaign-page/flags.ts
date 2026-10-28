/**
 * Purpose: the flags on a campaign's entries (founders' decision of 2026-10-24: creator and sponsor entries flagged in
 *          every kind; V5-PROGRAM-SPEC 1.0.5 §5.5, §5.6, §9.5), as one pure rule the list, the chart and the tests share.
 *          From the chain only: the creator is the campaign's stored creator; a sponsor is a wallet with an added
 *          prize on this campaign (its `PrizeSponsor`, matched as the indexer matches it); a seeder entry carries the
 *          SEEDER bit of its join; a house entry is any entry made with a house or team key (the config's house opener
 *          or one of its team keys; Ronaldo, 2026-10-25); Turbo and voucher are their join's bits.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { JOIN_FLAGS, teamOf, type Campaign, type GlobalConfig } from "@brot/sdk/read";

export type Flag = "creator" | "sponsor" | "seeder" | "house" | "turbo" | "voucher";

/** Who the page knows as flagged: the campaign's creator, its sponsors' wallets, the house's keys. */
export type FlagContext = { creator: string; sponsors: ReadonlySet<string>; house: ReadonlySet<string> };

export function flagContextOf(
  campaign: Pick<Campaign, "creator">,
  config: Pick<GlobalConfig, "team" | "teamLen" | "roles">,
  sponsors: Iterable<string>,
): FlagContext {
  const house = new Set<string>(teamOf(config as GlobalConfig).map(String));
  const opener = String(config.roles.houseOpener);
  if (opener !== "11111111111111111111111111111111") house.add(opener);
  return { creator: String(campaign.creator), sponsors: new Set(sponsors), house };
}

/** The flags of one entry, in a fixed order: who made it first, then how it was paid. */
export function flagsOf(entry: { baker: string; flags: number }, ctx: FlagContext): Flag[] {
  const out: Flag[] = [];
  if (entry.baker === ctx.creator) out.push("creator");
  if (ctx.sponsors.has(entry.baker)) out.push("sponsor");
  if ((entry.flags & JOIN_FLAGS.seeder) !== 0) out.push("seeder");
  if (ctx.house.has(entry.baker)) out.push("house");
  if ((entry.flags & JOIN_FLAGS.turbo) !== 0) out.push("turbo");
  if ((entry.flags & JOIN_FLAGS.voucher) !== 0) out.push("voucher");
  return out;
}

/** The flags that mark who stands behind an entry (the chart marks these, not how it was paid). */
export const WHO: readonly Flag[] = ["creator", "sponsor", "seeder", "house"];

export const marked = (flags: readonly Flag[]): boolean => flags.some((f) => WHO.includes(f));
