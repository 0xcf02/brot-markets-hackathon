/**
 * Purpose: the campaign page's words for what v5 adds (Sprint 34; D-m vocabulary; English per L-01): the creator's
 *          cancel before the first entry, the added prizes (the "sponsored by" badge, adding one within the limits, the
 *          share card), the flags on the entries of the creator, a sponsor, a seeder and the house, and the seeded-pot
 *          notice. Every number is the campaign's or the config's, passed in; none is written here. The seeded-pot, the
 *          flags' and the added prize's public notices are drafts for the lawyer [AC], never presented as approved; the
 *          tag stays in these comments, never in the shown text (Sprint 36 lane s36f1, the pre-beta pass's F5). A list
 *          the page could not read says so, with a way to try again (Sprint 36 lane s36f2).
 * Version: 0.2.2 (Sprint 36 lane s36f2: a list not loaded; 0.2.1, no drafting tag on screen)
 * Sprint:  34 (the site for v5); 36
 */
import { usdcText } from "../usdc/money";
import { formatSol } from "@brot/sdk/read";

import { pct } from "../entry/copy";

const sol = (lamports: bigint) => formatSol(lamports).replace(/\.?0+$/, "");
const usd = (whole: bigint) => `US$${whole.toLocaleString("en-US")}`;

export const CANCEL = {
  title: "Cancel this campaign",
  button: "Cancel this campaign",
  lead: "You opened this campaign and no baker has joined yet, so you can still cancel it.",
  what: (credit: boolean) =>
    credit
      ? "The Levain credit you used is not given back, and the question can be opened again while its deadline is ahead."
      : "Your prize comes back to you, Brot keeps the opening fee, and the question can be opened again while its deadline is ahead.",
  sponsors: (n: number) =>
    n === 0
      ? null
      : `${n === 1 ? "The prize a sponsor added returns its pot part" : `The ${n} prizes sponsors added return their pot parts`} to the sponsor; Brot keeps its part of them.`,
  entries: "A baker has joined this campaign: it can no longer be cancelled.",
  closed: "Only an open campaign's creator can cancel it, before the first entry.",
} as const;

export const SPONSOR = {
  title: "Prizes added to the pot",
  added: (sol: string, unit = "SOL") => `+ ${sol} ${unit} added to the pot by its sponsors, on no side`,
  creditNoPrize: "No prize from the opening: it was opened with a Levain credit.",
  by: "Sponsored by",
  creatorOwn: "the creator",
  item: (who: string, amount: bigint, prize: bigint, unit = "SOL") =>
    `${who}: ${usd(amount)}, ${unit === "USDC" ? usdcText(prize) : sol(prize)} ${unit} into the pot`,
  none: "No prize has been added to this pot yet.",
  add: "Add a prize to this pot",
  addLead: (min: bigint, max: bigint, left: number) =>
    `Any wallet but Brot's judges can add one prize per campaign, from ${usd(min)} to ${usd(max)}, while entries are open. ${left === 1 ? "One place is left" : `${left} places are left`}.`,
  creatorLead: (min: bigint, minLamports: bigint, priced: boolean) =>
    priced
      ? `As this campaign's creator you can add your own prize, from ${usd(min)} (its minimum entry, ${sol(minLamports)} SOL, at SOL/USD now) up.`
      : `As this campaign's creator you can add your own prize, from its minimum entry (${sol(minLamports)} SOL) up.`,
  full: "This pot already has every sponsor it can take.",
  split: (potBps: number) =>
    `${pct(potBps)} of what you pay goes into the pot for the winners; Brot's part waits until the campaign closes, and comes back to you with the pot's part if the campaign is voided.`,
  amount: "Amount, in whole US$",
  prepare: "Review the prize",
  amountBad: (min: bigint, max: bigint) => `A whole number of US$ from ${usd(min)} to ${usd(max)}.`,
  /**
   * Said before the wallet signs an added prize (the privacy draft's sponsors section). [AC] The wording waits for the
   * lawyer.
   */
  publicNotice:
    "Adding a prize is public and permanent: your wallet, the US$ you add and its part in the pot are recorded on-chain for anyone to read; this page names your wallet among the sponsors and marks your own entries in this campaign as a sponsor's.",
  card: "Share card",
  cardLead: "A picture of this pot and its sponsors, drawn in your browser, to post wherever you like.",
  download: "Download the card",
} as const;

/** The flags on an entry, in the list and the chart, with the notice every kind's page carries. */
export const FLAGS = {
  creator: "Creator",
  sponsor: "Sponsor",
  seeder: "Seeder",
  house: "House",
  turbo: "Turbo",
  voucher: "Voucher",
  /** [AC] The wording waits for the lawyer. */
  notice:
    "Entries by this campaign's creator, its sponsors, seeders and Brot's own wallets are marked in the list and the chart, so you can see who is on each side.",
  legend: "Marked entries",
} as const;

/** The seeded-pot notice, shown when a seeder joined. [AC] The wording waits for the lawyer. */
export const SEEDED = {
  title: "A seeder joined this pot",
  /** In the campaign's currency (2026-11-11): a USDC campaign's seeded units in USDC, never as SOL. */
  text: (yes: bigint, no: bigint, unit = "SOL") =>
    `Seeders added ${unit === "USDC" ? usdcText(yes) : sol(yes)} ${unit} on YES and ${unit === "USDC" ? usdcText(no) : sol(no)} ${unit} on NO in the first half of the entry window. A seeder's entry is an entry like any other: it can win or lose, it earns no Crumbs and it is not ranked.`,
} as const;

/** A list read from the chain that still failed after its tries (list-retry.ts): said, never hidden (Sprint 36 s36f2). */
export const LISTS = {
  sponsorsFailed: "The prizes added to this pot could not be loaded right now.",
  vouchersFailed: "Your vouchers could not be loaded right now, so a voucher you hold may be missing here.",
  retry: "Try again",
} as const;
