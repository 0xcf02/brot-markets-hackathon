/**
 * Purpose: one win in words and numbers, as the Victory Screen and its card show it: amounts in the campaign's own
 *          currency (SOL trimmed to the digits that matter, at least two; USDC to the cent), what was won (net) with
 *          its sign, the US$ value of a SOL win at the price read now (display only, never a price a transaction
 *          used), the day of the result, the kind's tile in the dark palette, and the card's input. Pure, so tests
 *          read it.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { Outcome, ReaderKind, type Campaign } from "@brot/sdk/read";

import type { KindName } from "@/features/campaign-page/proof";
import { KIND_NAME } from "@/features/campaigns/readings";
import { figure, moneyOf, type Money } from "@/features/usdc/money";
import type { CardInput } from "./card-layout";
import { LINES } from "./copy";
import { enteredOf, multipleOf, netOf, receivedOf, sidesOf, type Win } from "./model";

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
  card: CardInput;
};

export function winView(
  campaign: Campaign,
  win: Win,
  question: string,
  price: { price: bigint; exponent: number } | null,
  link: string,
  devnet: boolean,
): WinView {
  const money = moneyOf(campaign.currency);
  const kind = KIND_NAME[ReaderKind[campaign.kind]] ?? "price";
  const outcome = campaign.outcome === Outcome.No ? "NO" : "YES";
  const some = (v: bigint) => (v > 0n ? amountOf(v, money) : null);
  const net = `+${amountOf(netOf(win), money)}`;
  const usd = money === "SOL" ? usdOf(netOf(win), price) : null;
  const pot = campaign.poolYes + campaign.poolNo + campaign.prizeLamports + campaign.sponsorPrizeLamports;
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
    sides: sidesOf(win),
    entered: amountOf(enteredOf(win), money),
    enteredTurbo: some(win.put.turbo),
    enteredVoucher: some(win.put.voucher),
    received: amountOf(receivedOf(win), money),
    receivedTurbo: some(win.back.turbo),
    pot: amountOf(pot, money),
    resolvedOn,
    resolvedShort: shortDayOf(when),
    line: LINES[Number(campaign.id % BigInt(LINES.length))],
  } as const;
  const card: CardInput = {
    coin: money,
    multiple: view.multiple,
    net,
    entered: view.entered,
    usd,
    outcome,
    question,
    kind: TILE[kind],
    resolvedOn,
    link,
    devnet,
    line: view.line,
  };
  return { ...view, card };
}
