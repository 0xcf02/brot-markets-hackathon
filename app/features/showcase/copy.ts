/**
 * Purpose: the words of the sponsored campaigns' showcase at /sponsored (Sprint 34; D-m vocabulary): open campaigns
 *          whose pot holds a sponsor's added prize, by bracket of the largest sponsorship [AC]. Amounts are the
 *          campaigns' and the config's, passed in.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
const usd = (whole: bigint) => `US$${whole.toLocaleString("en-US")}`;

export const SHOWCASE = {
  kicker: "Sponsored",
  title: "Sponsored campaigns",
  lead: "Open campaigns whose pot a sponsor added a prize to, grouped by the largest sponsorship. A sponsor's prize goes to the winners when the pot splits. Nothing here is ranked: sponsoring never moves a wallet on the leaderboard.",
  bracket: (from: bigint, to: bigint) => `${usd(from)} to ${usd(to)}`,
  item: (title: string, top: bigint, n: number) =>
    `${title}: up to ${usd(top)} from ${n === 1 ? "one sponsor" : `${n} sponsors`}`,
  none: "No campaign in this bracket right now.",
  loading: "Reading the campaigns…",
  failed: "The campaigns could not be read. Try again later.",
  capped: (read: number, total: number) =>
    `Showing the sponsored ones among the first ${read.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} open campaigns.`,
} as const;
