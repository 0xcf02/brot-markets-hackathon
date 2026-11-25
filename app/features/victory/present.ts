/**
 * Purpose: one win in words and numbers, as the Victory Screen and its card show it: amounts in the campaign's own
 *          currency (SOL trimmed to the digits that matter, at least two; USDC to the cent), what was won (net) with
 *          its sign, the US$ value of a SOL win at the price read now (display only, never a price a transaction
 *          used), the day of the result, the kind's tile in the dark palette, and the card's input. Pure, so tests
 *          read it. The campaign comes from its account (the live page) or from the read API once it closed. Since
 *          2026-11-16 the view carries the settlement a shared link names, and the server's card uses it too.
 * Version: 0.3.0 (the shared link's key; 0.2.0, a closed campaign's win; 0.1.0, the first screen)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { Outcome, ReaderKind, type Campaign } from "@brot/sdk/read";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import type { KindName } from "@/features/campaign-page/proof";
import { KIND_NAME } from "@/features/campaigns/readings";
import { figure, moneyOf, type Money } from "@/features/usdc/money";
import type { CardInput } from "./card-layout";
import { LINES } from "./copy";
import { enteredOf, multipleOf, netOf, receivedOf, sidesOf, type Win } from "./model";
import { CAKE_COPY } from "@/features/cake/copy";
import { itemCakeOf } from "@/features/cake/naming";
import { kindAnswers } from "@/features/cake/view";
import { shareKeyOf } from "./share-link";

/** The kinds as the card and the receipt name them: the letters of `KindTile`. */
export const TILE: Record<KindName, { letter: string; label: string }> = {
  price: { letter: "$", label: "Price" },
  burn: { letter: "B", label: "Burn" },
  lock: { letter: "L", label: "Lock" },
  pool: { letter: "P", label: "Pool" },
  stake: { letter: "V", label: "Stake" },
  curve: { letter: "G", label: "Graduation" },
  checkins: { letter: "C", label: "Check-ins" },
  average: { letter: "A", label: "Average price" },
  close: { letter: "T", label: "Price at close" },
  clock: { letter: "K", label: "Clock" },
  "stake-share": { letter: "S", label: "Stake share" },
  cake: { letter: CAKE_COPY.tile, label: CAKE_COPY.kind },
};

/** The number in an amount as shown, and its decimals, for the count-up: "+3.17 SOL" → 3.17, 2. */
export function countOf(shown: string): { value: number; decimals: number } {
  const digits = /[\d,]+(?:\.(\d+))?/.exec(shown);
  if (!digits) return { value: 0, decimals: 0 };
  return { value: Number(digits[0].replace(/,/g, "")), decimals: digits[1]?.length ?? 0 };
}

/** "3.17 SOL", "0.0042 SOL", "12.50 USDC". */
export function amountOf(value: bigint, money: Money): string {
  const n = figure(value, money);
  return `${money === "SOL" ? n.replace(/(\.\d\d\d*?)0+$/, "$1") : n} ${money}`;
}

/** A SOL amount in US$ at `price` (an integer and its power of ten), to the cent: "≈ US$594.06". */
export function usdOf(lamports: bigint, price: { price: bigint; exponent: number } | null): string | null {
  if (!price || price.price <= 0n || lamports <= 0n) return null;
  const up = 10n ** BigInt(Math.max(0, price.exponent));
  const down = 10n ** 9n * 10n ** BigInt(Math.max(0, -price.exponent));
  const cents = (lamports * price.price * up * 100n) / down;
  return `≈ US$${(cents / 100n).toLocaleString("en-US")}.${(cents % 100n).toString().padStart(2, "0")}`;
}

/** "Nov 12" for a time in seconds, in UTC: the receipt's short day. */
export const shortDayOf = (seconds: bigint): string =>
  new Date(Number(seconds) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Nov 12, 2026" for a time in seconds, in UTC. */
export const dayOf = (seconds: bigint): string =>
  new Date(Number(seconds) * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

export type WinView = {
  money: Money;
  kind: KindName;
  outcome: "YES" | "NO";
  /** The result's word as shown: YES or NO, or kind 19's answer name. */
  outcomeWord?: string;
  question: string;
  multiple: string;
  net: string;
  usd: string | null;
  sides: string;
  entered: string;
  enteredTurbo: string | null;
  enteredVoucher: string | null;
  received: string;
  receivedTurbo: string | null;
  pot: string;
  resolvedOn: string;
  /** "Nov 12": the receipt's day. */
  resolvedShort: string;
  /** Baked's line in the bubble, picked by the campaign's number. */
  line: string;
  /** The settlement a shared link names (share-link.ts), when the win was read from the chain. */
  shareKey: string | null;
  card: CardInput;
};

/** What the screen needs of the campaign, from its account while it lives or from the indexer once closed. */
export type WinCampaign = {
  id: bigint;
  money: Money;
  /** The reader kind's name, as `ReaderKind` names it ("PriceTouch"). */
  kind: string;
  outcome: "YES" | "NO";
  /** The result's word as shown: YES or NO, or kind 19's answer name. */
  outcomeWord?: string;
  pot: bigint;
  /** When the result was recorded (seconds); 0 when unknown, and the settlement's time is shown. */
  resolvedAt: bigint;
  /** Sprint 47: a kind 19 house demonstration, by its Cake's flag: no win-share link (section 7.9). */
  demo?: boolean;
  /** Sprint 47: kind 19's answers' names, from its Cake (the neutral pair when it is not read). */
  answers?: { yes: string; no: string };
};

export const winCampaignOf = (c: Campaign): WinCampaign => ({
  id: c.id,
  money: moneyOf(c.currency),
  kind: ReaderKind[c.kind] ?? "",
  outcome: c.outcome === Outcome.No ? "NO" : "YES",
  pot: c.poolYes + c.poolNo + c.prizeLamports + c.sponsorPrizeLamports,
  resolvedAt: c.resolvedAt,
});

/** A closed campaign as the read API gives it (the account is gone once every payout went out). */
export const closedWinCampaignOf = (c: ClosedCampaign): WinCampaign => ({
  // Sprint 48: a kind 19 win by the indexer's `house_demo`; unknown (null) or absent, hidden on a House opening.
  demo: c.kind === "CakeAnswer" && (c.house_demo ?? c.origin === "House"),
  id: BigInt(c.id),
  money: c.currency === "Usdc" ? "USDC" : "SOL",
  kind: c.kind,
  outcome: c.outcome === "No" ? "NO" : "YES",
  pot: BigInt(c.pool_yes) + BigInt(c.pool_no) + BigInt(c.prize_lamports) + BigInt(c.sponsor_prize_lamports),
  resolvedAt: 0n,
  // Sprint 49: a closed kind 19 win names its answers from the item's `cake`; the neutral pair without one.
  answers: itemCakeOf(c)?.names ?? undefined,
});

export function winView(
  campaign: WinCampaign,
  win: Win,
  question: string,
  price: { price: bigint; exponent: number } | null,
  link: string,
  devnet: boolean,
): WinView {
  const { money, outcome, pot } = campaign;
  const kind = KIND_NAME[campaign.kind] ?? "price";
  // Sprint 47 (red team H1): kind 19's result and sides by its answers' names, never YES or NO.
  const names = kindAnswers(campaign.kind, campaign.answers ? { answers: campaign.answers } : null);
  const outcomeWord = outcome === "YES" ? names.yes : names.no;
  const some = (v: bigint) => (v > 0n ? amountOf(v, money) : null);
  const net = `+${amountOf(netOf(win), money)}`;
  const usd = money === "SOL" ? usdOf(netOf(win), price) : null;
  const when = campaign.resolvedAt > 0n ? campaign.resolvedAt : (win.settledAt ?? 0n);
  const resolvedOn = dayOf(when);
  const view = {
    money,
    kind,
    outcome,
    question,
    multiple: multipleOf(win),
    net,
    usd,
    sides: sidesOf(win, names),
    outcomeWord,
    entered: amountOf(enteredOf(win), money),
    enteredTurbo: some(win.put.turbo),
    enteredVoucher: some(win.put.voucher),
    received: amountOf(receivedOf(win), money),
    receivedTurbo: some(win.back.turbo),
    pot: amountOf(pot, money),
    resolvedOn,
    resolvedShort: shortDayOf(when),
    line: LINES[Number(campaign.id % BigInt(LINES.length))],
    shareKey: campaign.demo ? null : shareKeyOf(win),
  } as const;
  const card: CardInput = {
    coin: money,
    multiple: view.multiple,
    net,
    entered: view.entered,
    usd,
    outcome,
    outcomeWord,
    question,
    kind: TILE[kind],
    resolvedOn,
    link,
    devnet,
    line: view.line,
  };
  return { ...view, card };
}
