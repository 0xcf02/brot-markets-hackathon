/**
 * Purpose: the home page's words (the UI overhaul), from the approved prototype (prototype-lab/campaigns, home.js and
 *          home-mosaic.js) where they hold on devnet, and changed where they do not: Brot's service sends the payouts
 *          after the review window, with no time promised (D3 of 2026-11-01), and a reserved creator share has its
 *          "Receive". A copy file, so the vocabulary test reads it. Since Sprint 34 no rate or amount is written here:
 *          the top line takes the config's tiers (use-opening-now.ts), and the steps name them. Since 0.3.0 no Pyth in
 *          the cost line or the principles, and no line under a slide's sides (Ronaldo, 2026-11-13).
 * Version: 0.3.1 (2026-11-14: "Answered recently" empty names its window; 0.3.0, no Pyth, no slide note; 0.2.2,
 *          Sprint 36: the keeper settles, D3; 0.2.1, Sprint 34's review)
 * Sprint:  10 (campaign list), in the UI overhaul; 34; 36; outside the roadmap, 2026-11-13 and 2026-11-14
 */
import { pct } from "../entry/copy";
import type { OpeningTerms } from "./use-opening-now";

const usd = (whole: bigint) => `US$${whole.toLocaleString("en-US")}`;

/** One value, or the lowest to the highest: "1%", "1% to 1.5%". Empty for no value. */
export function spanOf<T extends number | bigint>(values: readonly T[], text: (v: T) => string): string {
  if (values.length === 0) return "";
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const [lo, hi] = [sorted[0] as T, sorted[sorted.length - 1] as T];
  return lo === hi ? text(lo) : `${text(lo)} to ${text(hi)}`;
}

/** The config's tiers as the page says them: their prices, prize shares and creator shares. */
export const tierSpans = (t: OpeningTerms) => ({
  price: spanOf(
    t.tiers.map((x) => x.priceUsd),
    usd,
  ),
  prize: spanOf(
    t.tiers.map((x) => x.prizeBps),
    pct,
  ),
  share: spanOf(
    t.tiers.map((x) => x.creatorShareBps),
    pct,
  ),
});

export const HOME = {
  // The pitch's cover, in the site's own vocabulary (Ronaldo, 2026-10-11).
  title: "Campaigns the chain resolves.",
  sub: "Permissionless campaigns that turn on-chain milestones into growth, settled by the chain itself.",
  open: "Open a campaign",
  // No-break spaces keep the second clause whole, so a phone breaks the line at the "·". The config's tiers once read.
  cost: (t: OpeningTerms | null) =>
    t && t.tiers.length > 0
      ? `Opening a campaign costs ${tierSpans(t).price} in SOL, by tier · ${tierSpans(t).prize} becomes its prize`
      : "Opening a campaign costs its tier's price in SOL · the tier's prize share becomes its prize",
  // The creator's share is of the entries, never of the prize (the fee page's words); the hook a creator comes for.
  creator: (t: OpeningTerms | null) =>
    t && t.tiers.length > 0
      ? `The creator gets ${tierSpans(t).share} of all entries, by tier, when YES or NO wins`
      : "The creator gets its tier's share of all entries when YES or NO wins",
  /** What the first tier, the Loaf, costs now: the quote is the Loaf's (use-opening-now.ts). */
  now: (sol: string, usd: string) => `A Loaf now ${sol} at SOL/USD ${usd}`,
  reading: "Reading the SOL/USD price…",
  paused: "New campaigns are paused right now.",
  stale: "Paid openings wait for a fresh SOL/USD price.",
  openNow: "Open now",
  noOpen: "No campaign takes entries on the home page right now.",
  closing: "Closing soon",
  answered: "Answered recently",
  nothingOpen: "Nothing is open right now.",
  nothingAnswered: "Nothing answered in the last three days.",
  how: "How it works",
  howLink: "Every step, fee and refund",
  howClose: "Hide “How it works”",
  howCloseHint: "Hide this in this browser. Every step stays on the How it works page.",
  loadFailed: "Couldn't load campaigns.",
  loadFailedNote: "Your SOL is on-chain and unaffected. Reload the page to try again.",
} as const;

/** The home page's tour reads no config: it names the rates, and the campaign and the creation box say them. */
export const STEPS: readonly (readonly [string, string])[] = [
  [
    "Open a campaign",
    "Any wallet opens one at a tier's price in SOL, Loaf, Batch or Bakery: the tier's prize share is a prize in the pot, the rest goes to Brot. The site writes the campaign from the kind, the account, the target and the date.",
  ],
  [
    "Join YES or NO with SOL",
    "Bakers put SOL on a side, from the campaign's minimum entry. Chance is each side's share of the entries. Entries close before the deadline, by a share of the campaign's length, or once the answer is known.",
  ],
  [
    "The program reads the answer",
    "Target met: YES. Deadline passed without it: NO. After the campaign's review window, the winning side splits the pot, and one-sided pots and voided campaigns refund every entry.",
  ],
];

export const PRINCIPLES: readonly (readonly ["eye" | "vault" | "wallet", string, string])[] = [
  [
    "eye",
    "The chain answers",
    "A campaign opens only if a Solana account holds its answer; a price campaign reads its price account on-chain. No human picks the winner: the review window can confirm or void a result, never switch it.",
  ],
  [
    "vault",
    "One pot, in SOL",
    "YES or NO, one pot. The winning side splits it with the prize. Brot keeps a fee on the losing side; the creator gets its tier's share of the entries.",
  ],
  [
    "wallet",
    "Paid to your wallet",
    "After the campaign's review window, Brot's service sends the payouts to the wallets that entered; anyone can send them too, and no time is promised. No early exit.",
  ],
];

/** A price campaign's slide (2026-11-13, the founder's design "2a"): the live chart and the latest entries. */
export const LIVE = {
  priceNow: (asset: string) => `${asset} price now`,
  live: "LIVE",
  yesIf: (above: boolean) => `YES if at or ${above ? "above" : "below"}`,
  ranges: "Chart range",
  chart: (asset: string) => `${asset}: the price the program reads over time, with the target`,
  hint: "Ctrl + scroll to zoom",
  help: "Ctrl and the mouse wheel zoom in and out; drag to move; double-click to see it all.",
  reset: "Reset zoom",
  noHistory: "No recorded prices for this range yet: the line grows as the price is read.",
  entriesClose: "Entries close in",
  deadline: "Deadline in",
  over: "over",
  openedBy: "Opened by",
  account: "Account",
  lastRead: "Last read",
  whoReads: "Who reads it",
  whoReadsValue: "Brot's service · anyone",
  latest: "Latest entries",
  all: (n: number) => `All ${n} ${n === 1 ? "baker" : "bakers"} →`,
  none: "No entries yet. Be the first.",
} as const;

/** The phone's "Open now" slide (2026-11-14, the founder's phone design): the wide slide's words, shorter. */
export const PHONE = {
  now: (asset: string) => `${asset} now`,
  yesIf: (comparator: string) => `YES if ${comparator}`,
  pot: (bakers: number) => `In the pot · ${bakers} ${bakers === 1 ? "baker" : "bakers"}`,
  noEntries: "No entries yet",
  lone: "One-sided so far",
  previous: "Previous campaign",
  next: "Next campaign",
} as const;

/** The toolbar: the five states and "Saved", the kinds, the sort, and the switch for unlisted campaigns. */
export const TOOLBAR = {
  states: {
    ...{ open: "Open", closed: "Closed", in_review: "In review", paid: "Paid", refunded: "Refunded" },
    ...{ void: "Voided", saved: "Saved" },
  },
  sorts: { ranking: "Ranked", pot: "Pot", close: "Entries close", chance: "YES chance" },
  sort: "Sort",
  allKinds: "All kinds",
  unlisted: "All campaigns, unlisted too",
  listedOnly: "Listed campaigns only",
  count: (n: number) => `${n || "No"} campaign${n === 1 ? "" : "s"}`,
  empty: "No campaigns here.",
  emptySaved: "Nothing saved yet. The bookmark on a card keeps it here, in this browser.",
  closedFailed:
    "Finished campaigns (paid, refunded and voided, whose accounts are closed) could not be read right now, so only the ones still on-chain are listed here. Reload to try again.",
  clear: "Clear filters",
} as const;
