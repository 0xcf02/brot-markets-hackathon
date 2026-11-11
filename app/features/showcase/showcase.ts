/**
 * Purpose: the showcase of sponsored campaigns (V5-PROGRAM-SPEC 1.0.5 §5.5; Sprint 34), pure: the campaigns still taking
 *          entries whose pot holds a third party's added prize, each placed in a bracket by its largest sponsorship
 *          (campaign-page/sponsor.ts's brackets over the config's sponsor range, the per-sponsor cap closing the last
 *          [AC]), biggest first within a bracket. The creator's own prize is not a sponsorship and places nothing. A
 *          showcase, kept apart from the ranking: nothing paid enters the ranking (X1.9). The open campaigns are read
 *          page by page, up to a cap the page names when it is reached.
 * Version: 0.1.1 (Sprint 34's review: every page of open campaigns, up to the cap)
 * Sprint:  34 (the site for v5)
 */
import { bracketOf, bracketsOf } from "../campaign-page/sponsor";

/** The fields of the read API's campaign JSON the showcase reads (its v5 `sponsors`, dto-v5.ts). */
export type SponsoredDto = {
  address: string;
  id: string;
  state: string;
  sponsors?: { items?: readonly { sponsor: string; is_creator: boolean; usd: string }[] };
};

export type Placed<T> = { campaign: T; top: bigint; sponsors: number };
export type Bracket<T> = { from: bigint; to: bigint; campaigns: Placed<T>[] };

export function showcaseOf<T extends SponsoredDto>(campaigns: readonly T[], min: bigint, max: bigint): Bracket<T>[] {
  const brackets = bracketsOf(min, max).map((b) => ({ ...b, campaigns: [] as Placed<T>[] }));
  for (const campaign of campaigns) {
    if (campaign.state !== "open") continue;
    const third = (campaign.sponsors?.items ?? []).filter((s) => !s.is_creator && /^\d{1,12}$/.test(s.usd));
    if (third.length === 0) continue;
    const top = third.reduce((best, s) => (BigInt(s.usd) > best ? BigInt(s.usd) : best), 0n);
    const at = bracketOf(top, brackets);
    if (at >= 0) brackets[at].campaigns.push({ campaign, top, sponsors: third.length });
  }
  for (const b of brackets) b.campaigns.sort((x, y) => (x.top === y.top ? 0 : x.top > y.top ? -1 : 1));
  return brackets.reverse();
}

/** The read API's page size (its `limit` is 1 to 100) and the pages the showcase reads at most. */
export const SHOWCASE_PAGE = 100;
export const SHOWCASE_PAGES = 10;

type Page<T> = { campaigns: readonly T[]; total: number; chain_time: string };

/**
 * Every open campaign, page after page through the read API, at most `SHOWCASE_PAGES` pages: `campaigns` is what was
 * read and `total` how many the API counts, so the page can say when it shows only the first of them.
 */
export async function readOpen<T>(
  list: (q: { state: "open"; limit: number; offset: number }) => Promise<Page<T>>,
): Promise<{ campaigns: T[]; total: number; chainTime: string }> {
  const campaigns: T[] = [];
  let total = 0;
  let chainTime = "0";
  for (let n = 0; n < SHOWCASE_PAGES; n++) {
    const page = await list({ state: "open", limit: SHOWCASE_PAGE, offset: n * SHOWCASE_PAGE });
    if (n === 0) chainTime = page.chain_time;
    total = page.total;
    campaigns.push(...page.campaigns);
    if (page.campaigns.length < SHOWCASE_PAGE || campaigns.length >= total) break;
  }
  return { campaigns, total, chainTime };
}
