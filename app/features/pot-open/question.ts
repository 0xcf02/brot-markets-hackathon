/**
 * Purpose: a pot's creation draft and the question it names (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 6.4, 6.5 and 8.2;
 *          Sprint 50): "which rises most" or "which falls most" over three to eight prices (F4), "where does a price close" in
 *          two to seven bounds (F5 on a price, question 71) and "where does the next epoch's average slot time land" in two to
 *          seven bounds in milliseconds (F5 on the Clock, question 76), written as the program's `PotAsk`: the feeds by their
 *          index in the devnet list, the order, the values. A price bound is typed in US dollars and stored at the exponent the
 *          feed's live account holds, read first; a Clock question names the next epoch E and E + 1 and a deadline an hour
 *          before E + 2 starts at the measured pace. What the draft lacks is a `Gap`, never a thrown error; the program decides
 *          every rule (the SDK's `preparePotOpening` runs them).
 * Version: 0.2.0 (Sprint 50: F5, the world the draft is read against; 0.1.0)
 * Sprint:  50 (lane qw)
 */
import {
  Currency,
  feedLabel,
  feedsOf,
  Format,
  projectedStart,
  SubjectSource,
  type ChainTime,
  type EpochPace,
  type GlobalConfig,
  type PotAsk,
} from "@brot/sdk/read";

export type { PotShape } from "../pot/gate";
import type { PotShape } from "../pot/gate";
import { usdcOn } from "../usdc/switches";
import { FIRST_FIELDS, type FormatFields } from "./format-fields";

export type PotDraft = {
  shape: PotShape;
  /** The prices, as the feeds' Pyth symbols; a range question on a price reads the first only. */
  tickers: string[];
  /** Days to the deadline, a whole number as typed (a price question; a Clock question's is its epoch's). */
  days: string;
  /** F5's bounds, comma-separated, strictly increasing: US dollars on a price, milliseconds on the Clock. */
  bounds: string;
  /** The tier, 1 to 3 (a wallet's opening is always paid here). */
  tier: number;
  /** The pot's money (Sprint 51): SOL, or USDC where the config's USDC switch is on (`openCurrency`). */
  currency: "sol" | "usdc";
  /** What the four formats of Sprint 51 add (./format-fields.ts); the other shapes never read it. */
  f: FormatFields;
};

export const FIRST_DRAFT: PotDraft = {
  shape: "rises",
  tickers: ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD"],
  days: "7",
  bounds: "",
  tier: 1,
  currency: "sol",
  f: FIRST_FIELDS,
};

/** The money the box offers: both while the config's USDC switch is on, none to choose (SOL) otherwise. */
export const currencyChoices = (config: GlobalConfig | null | undefined): ("sol" | "usdc")[] =>
  usdcOn(config) ? ["sol", "usdc"] : [];

/** The currency a draft opens in: USDC only while the config's USDC switch is on, SOL always otherwise (the program refuses it off). */
export const openCurrency = (config: GlobalConfig | null | undefined, d: Pick<PotDraft, "currency">): Currency =>
  d.currency === "usdc" && usdcOn(config) ? Currency.Usdc : Currency.Sol;

/** What a draft still lacks, in the order the form asks for it. */
export type Gap =
  | "tickers"
  | "days"
  | "bounds"
  | "price"
  | "pace"
  | "targets"
  | "periods"
  | "until"
  | "waits"
  | "edges"
  | "change"
  | "duplicate";

/** What the draft is read against: the chain's clock, the feed's live exponent (a price range question) and the pace. */
/** `of` is the ticker the exponent was read for: a read of another ticker never counts. */
export type PotWorld = {
  chain: ChainTime;
  exponent: number | null;
  pace: EpochPace | null;
  of?: string | null;
  /** Each price's live exponent, by ticker (a "which gets there first" question on prices: a target is stored at its own feed's). */
  exponents?: Record<string, number>;
};

const DAY = 86_400n;
const GRID = 300n;
/** A Clock question's deadline sits this long before E + 2 starts, so a faster pace never passes it (`clock_at_birth`). */
const CLOCK_MARGIN = 3_600n;

/** The price feeds a question may name: the devnet list, by ticker. */
export const priceChoices = (): { symbol: string; name: string }[] =>
  feedsOf("devnet").map(([, symbol]) => ({ symbol, name: feedLabel(symbol).replace(/\/USD$/, "") }));

/**
 * The tickers in the program's canonical order, ascending by feed id (`checkOrder`: a subject list that is not ascending is
 * `CakeContentInvalid`), whatever order the opener picked them in; a ticker not on the list sorts last (the draft lacks it).
 */
export function inFeedOrder<T>(items: readonly T[], tickerOf: (item: T) => string): T[] {
  const ids = new Map(feedsOf("devnet").map(([id, symbol]) => [symbol, id]));
  const key = (item: T) => ids.get(tickerOf(item)) ?? "~";
  return [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** The deadline `days` whole days after `now`, raised to the 300 s grid; `null` for anything but 1 to 365. */
export function deadlineOf(now: bigint, days: string): bigint | null {
  if (!/^\s*\d{1,3}\s*$/.test(days) || Number(days) < 1 || Number(days) > 365) return null;
  const at = now + BigInt(days.trim()) * DAY;
  return ((at + GRID - 1n) / GRID) * GRID;
}

/** A price bound typed in US dollars as the integer at `exponent` (a negative one); `null` for a malformed number. */
export function scaled(text: string, exponent: number): bigint | null {
  const places = -exponent;
  const m = /^(\d{1,9})(?:\.(\d{1,12}))?$/.exec(text);
  if (!m || places < 0 || places > 18) return null;
  const fraction = m[2] ?? "";
  if (fraction.length > places) return null;
  return BigInt(m[1]!) * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, "0") || "0");
}

/**
 * F5's bounds as the program stores them, strictly increasing, two to seven: US dollars at `exponent` on a price, whole
 * milliseconds on the Clock (`exponent` `null`); `null` for anything else.
 */
export function boundsOf(text: string, exponent: number | null = -8): bigint[] | null {
  const parts = text.split(",").map((p) => p.trim());
  if (parts.length < 2 || parts.length > 7) return null;
  const values = parts.map((p) => (exponent === null ? (/^\d{1,5}$/.test(p) ? BigInt(p) : null) : scaled(p, exponent)));
  if (values.some((v) => v === null)) return null;
  const ok = values as bigint[];
  return ok.every((v, i) => i === 0 || v > ok[i - 1]!) ? ok : null;
}

/** The deadline of a Clock question: an hour before the start of E + 2 at the measured pace, on the 300 s grid. */
export function clockDeadline(chain: ChainTime, pace: EpochPace): bigint {
  const end = projectedStart(chain.epoch + 3n, chain, pace) - CLOCK_MARGIN;
  return end - (((end % GRID) + GRID) % GRID);
}

/** The question a draft names against `world`, or what it lacks. */
export function askOf(d: PotDraft, world: PotWorld): { ask: PotAsk } | { gap: Gap } {
  const now = world.chain.unixTimestamp;
  const list = feedsOf("devnet");
  const indexOf = (symbol: string) => list.findIndex(([, s]) => s === symbol);
  const price = (symbol: string) => ({ source: SubjectSource.PythPrice, feedIndex: indexOf(symbol) });
  if (d.shape === "slot") {
    const bounds = boundsOf(d.bounds, null);
    if (!bounds) return { gap: "bounds" };
    if (!world.pace) return { gap: "pace" };
    const epoch = world.chain.epoch + 1n;
    return {
      ask: {
        format: Format.Ranges,
        answerCount: bounds.length + 1,
        subjects: [{ source: SubjectSource.Clock }],
        deadlineAt: clockDeadline(world.chain, world.pace),
        epochStart: epoch,
        epochEnd: epoch + 1n,
        values: bounds,
      },
    };
  }
  const deadlineAt = deadlineOf(now, d.days);
  if (deadlineAt === null) return { gap: "days" };
  if (d.shape === "ranges") {
    const first = d.tickers[0];
    if (!first || indexOf(first) < 0) return { gap: "tickers" };
    if (world.exponent === null) return { gap: "price" };
    const bounds = boundsOf(d.bounds, world.exponent);
    if (!bounds) return { gap: "bounds" };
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
  const unique = inFeedOrder([...new Set(d.tickers)], (s) => s);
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
