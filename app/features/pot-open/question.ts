/**
 * Purpose: a pot's creation draft and the question it names (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 6.4, 6.5 and 8.2;
 *          Sprint 50): "which rises most" or "which falls most" over three to eight prices (F4), or "where does a price close"
 *          in two to seven bounds (F5), the deadline on the 300 s grid, written as the program's `PotAsk`: the feeds by their
 *          index in the devnet list, the order, the values. Prices only from the feeds Brot records on devnet. What the draft
 *          lacks is a `Gap`, never a thrown error; the program decides every rule (the SDK's `preparePotOpening` runs them).
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { feedLabel, feedsOf, Format, SubjectSource, type PotAsk } from "@brot/sdk/read";

export type PotShape = "rises" | "falls" | "ranges";

export type PotDraft = {
  shape: PotShape;
  /** The prices, as the feeds' Pyth symbols; a range question reads the first only. */
  tickers: string[];
  /** Days to the deadline, a whole number as typed. */
  days: string;
  /** F5's bounds in US dollars, comma-separated, strictly increasing. */
  bounds: string;
  /** The tier, 1 to 3 (a wallet's opening is always paid here). */
  tier: number;
};

export const FIRST_DRAFT: PotDraft = {
  shape: "rises",
  tickers: ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD"],
  days: "7",
  bounds: "",
  tier: 1,
};

/** What a draft still lacks, in the order the form asks for it. */
export type Gap = "tickers" | "days" | "bounds";

const DAY = 86_400n;
const GRID = 300n;
const E8 = 100_000_000n;

/** The price feeds a question may name: the devnet list, by ticker. */
export const priceChoices = (): { symbol: string; name: string }[] =>
  feedsOf("devnet").map(([, symbol]) => ({ symbol, name: feedLabel(symbol).replace(/\/USD$/, "") }));

/** The deadline `days` whole days after `now`, raised to the 300 s grid; `null` for anything but 1 to 365. */
export function deadlineOf(now: bigint, days: string): bigint | null {
  if (!/^\s*\d{1,3}\s*$/.test(days) || Number(days) < 1 || Number(days) > 365) return null;
  const at = now + BigInt(days.trim()) * DAY;
  return ((at + GRID - 1n) / GRID) * GRID;
}

/** F5's bounds as the program stores them (US dollars at exponent -8); `null` unless 2 to 7, strictly increasing. */
export function boundsOf(text: string): bigint[] | null {
  const parts = text.split(",").map((p) => p.trim());
  if (parts.length < 2 || parts.length > 7 || parts.some((p) => !/^\d{1,9}(\.\d{1,8})?$/.test(p))) return null;
  const values = parts.map((p) => {
    const [whole, fraction = ""] = p.split(".");
    return BigInt(whole!) * E8 + BigInt(fraction.padEnd(8, "0"));
  });
  return values.every((v, i) => i === 0 || v > values[i - 1]!) ? values : null;
}

/** The question a draft names at chain time `now`, or what it lacks. */
export function askOf(d: PotDraft, now: bigint): { ask: PotAsk } | { gap: Gap } {
  const deadlineAt = deadlineOf(now, d.days);
  if (deadlineAt === null) return { gap: "days" };
  const list = feedsOf("devnet");
  const indexOf = (symbol: string) => list.findIndex(([, s]) => s === symbol);
  const price = (symbol: string) => ({ source: SubjectSource.PythPrice, feedIndex: indexOf(symbol) });
  if (d.shape === "ranges") {
    const bounds = boundsOf(d.bounds);
    if (!bounds) return { gap: "bounds" };
    const first = d.tickers[0];
    if (!first || indexOf(first) < 0) return { gap: "tickers" };
    return {
      ask: {
        format: Format.Ranges,
        answerCount: bounds.length + 1,
        subjects: [price(first)],
        deadlineAt,
        values: bounds,
      },
    };
  }
  const unique = [...new Set(d.tickers)];
  if (unique.length < 3 || unique.length > 8 || unique.some((s) => indexOf(s) < 0)) return { gap: "tickers" };
  return {
    ask: {
      format: Format.MultipleChoice,
      answerCount: unique.length,
      subjects: unique.map(price),
      deadlineAt,
      orderDesc: d.shape === "falls",
    },
  };
}
