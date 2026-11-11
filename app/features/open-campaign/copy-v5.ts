/**
 * Purpose: the creation box's words for v5 (Sprint 34; D-m vocabulary; English per L-01): the three tier cards (Loaf,
 *          Batch, Bakery), each priced and split by the config's own table; opening with a Levain credit; the duration
 *          picker from the program's minimum; the question that already has a campaign; and the keys the box turns
 *          away (a team key opens house campaigns in the team panel; the admin opens none). Every number is passed in
 *          from the config; none is written here.
 * Version: 0.1.1 (a credit opening goes to its campaign's page, 2026-11-05)
 * Sprint:  34 (the site for v5); outside the roadmap, 2026-11-05
 */
import { pct } from "../entry/copy";

const usd = (whole: bigint) => `US$${whole.toLocaleString("en-US")}`;

export const TIERS = {
  legend: "Choose the campaign's tier",
  names: ["Loaf", "Batch", "Bakery"] as const,
  price: (price: bigint) => usd(price),
  prize: (bps: number) => `${pct(bps)} becomes the pot's prize`,
  share: (bps: number) => `your share: ${pct(bps)} of the entries`,
  credits: (n: number) => `${n} Levain ${n === 1 ? "credit" : "credits"} left`,
} as const;

export const CREDIT = {
  toggle: "Open with a Levain credit",
  lead: "A Levain credit opens the campaign for free: nothing is charged, one credit of this tier is used, and the pot's prize is 0 unless you add your own prize on the campaign's page.",
  burned: "A cancel does not give the credit back.",
  free: "Free with a Levain credit",
  open: "Open with the credit",
  /** The preview's and the phone bar's button while the draft uses a credit: it leads to the credit's own button. */
  go: "Continue to the credit opening",
  opened: (path: string) => `Your campaign will be at ${path} once it lands; this page takes you there.`,
} as const;

export const DURATION = {
  legend: "How long the campaign runs",
  chips: [
    { label: "15 min", secs: 900 },
    { label: "30 min", secs: 1_800 },
    { label: "1 hour", secs: 3_600 },
    { label: "6 hours", secs: 21_600 },
    { label: "1 day", secs: 86_400 },
    { label: "3 days", secs: 259_200 },
    { label: "7 days", secs: 604_800 },
    { label: "30 days", secs: 2_592_000 },
  ],
  min: (secs: number) =>
    `A campaign runs at least ${secs >= 3_600 ? `${secs / 3_600} h` : `${Math.round(secs / 60)} minutes`}.`,
} as const;

export const DUPLICATE = {
  title: "This question already has a campaign",
  text: "One question, one campaign: join the one that exists, or change the target or the deadline.",
  link: "Go to that campaign",
} as const;

/** The box's own stops for v5, each with a short tag for the button. */
export const ISSUES_V5 = {
  teamKey: [
    "This wallet is a team key: team keys open house campaigns in the team panel, never here.",
    "Team key",
  ],
  admin: ["This wallet is Brot's admin key, which opens no campaign.", "Admin key"],
  duplicate: [DUPLICATE.title, "Already open"],
  creditsOff: ["Openings with a Levain credit are switched off right now.", "Credits off"],
  noCredit: ["This wallet holds no Levain credit of this tier.", "No credit"],
  creditsExpired: ["This wallet's Levain credits have expired.", "Credits expired"],
  // Sprint 37b: a draft left with a currency or a co-creator whose switch was turned off since.
  usdcOff: ["Campaigns in this currency cannot be opened right now: choose SOL.", "Currency closed"],
  coCreatorsOff: ["Openings with a co-creator are switched off right now.", "Co-creators off"],
  coCreatorNeeded: ["Type the co-creator's wallet and its part of the creator share, 0 to 10,000 bps.", "Name the co-creator"],
  tooSoon: [
    "The deadline is too close: a campaign runs at least the program's minimum, with a minute for your transaction to land. Pick a duration again.",
    "Deadline too close",
  ],
} as const satisfies Record<string, readonly [string, string]>;
