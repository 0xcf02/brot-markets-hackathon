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

/** The kinds' tiles on the card: the letters of `KindTile`, the dark tokens of `styles/tokens.css`. */
const TILE: Record<KindName, { letter: string; label: string; bg: string; fg: string }> = {
  price: { letter: "$", label: "Price", bg: "#2f3a4e", fg: "#f7eedb" },
  burn: { letter: "B", label: "Burn", bg: "#4a2d26", fg: "#f7b778" },
  lock: { letter: "L", label: "Lock", bg: "#393746", fg: "#c6c0e5" },
  pool: { letter: "P", label: "Pool", bg: "#3a3424", fg: "#e2c77e" },
  stake: { letter: "V", label: "Stake", bg: "#383440", fg: "#d0b9dc" },
  curve: { letter: "G", label: "Graduation", bg: "#3a332e", fg: "#e9cfb3" },
  checkins: { letter: "C", label: "Check-ins", bg: "#3a3424", fg: "#e2c77e" },
  average: { letter: "A", label: "Average price", bg: "#2f3a4e", fg: "#f7eedb" },
  close: { letter: "T", label: "Price at close", bg: "#2f3a4e", fg: "#f7eedb" },
};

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
  const resolvedOn = dayOf(campaign.resolvedAt > 0n ? campaign.resolvedAt : (win.settledAt ?? 0n));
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
    line: LINES[Number(campaign.id % BigInt(LINES.length))],
  } as const;
  const card: CardInput = {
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
  };
  return { ...view, card };
}
