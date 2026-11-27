/**
 * Purpose: the question a draft names in Sprint 51's four formats (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11; Sprint 52,
 *          carried from 51), written as the program's `PotAsk`: "which gets there first" (two to four prices, each with a
 *          target, in US dollars at its own feed's live exponent or as a percent change in basis points, and a way), "when"
 *          (the dates that split the periods, the last date, and a slot of the network or the start of an epoch), "how many"
 *          (two to ten prices, the count's ranges by their upper edges, higher or lower, the minimum change) and "in what
 *          order" (three prices). What the draft lacks is a `Gap`, never a thrown error; `validatePotOpen` decides every rule
 *          (the SDK's `preparePotOpening` runs it). A pure read of the draft: nothing here touches the chain.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { Direction, feedLabel, feedsOf, Format, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { targetText } from "../pot/question-new";
import { askOf, deadlineOf, inFeedOrder, scaled, type Gap, type PotDraft, type PotWorld } from "./question";
import type { RaceRow } from "./format-fields";

/** A race's rows in the program's canonical subject order (ascending feed id), each target and way with its price. */
export const raceRowsOf = (rows: readonly RaceRow[]): RaceRow[] => inFeedOrder(rows, (r) => r.ticker);

const MAX_BPS = 1_000_000n;
const MAX_DOWN_BPS = 9_999n;

/** `YYYY-MM-DD` as 00:00:00 UTC in whole seconds; `null` for anything that is not a real date from 2020 to 2100. */
export function dateAt(text: string): bigint | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (y < 2020 || y > 2100 || back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d)
    return null;
  return BigInt(ms / 1000);
}

/** One to six dates, strictly increasing; `null` for anything else. */
export function datesOf(text: string): bigint[] | null {
  const parts = text.split(",").map((p) => p.trim());
  if (parts.length < 1 || parts.length > 6) return null;
  const values = parts.map(dateAt);
  if (values.some((v) => v === null)) return null;
  const ok = values as bigint[];
  return ok.every((v, i) => i === 0 || v > ok[i - 1]!) ? ok : null;
}

/** A percent as typed ("10", "12.5", at most two decimals) in basis points, no more than `most`; `null` for anything else. */
export function bpsOf(text: string, most: bigint, zero = false): bigint | null {
  const m = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const bps = BigInt(m[1]!) * 100n + BigInt((m[2] ?? "").padEnd(2, "0") || "0");
  return (bps > 0n || zero) && bps <= most ? bps : null;
}

/** A count's upper edges: two to seven whole numbers, strictly increasing, from 1 to `most`; `null` for anything else. */
export function edgesOf(text: string, most: number): bigint[] | null {
  const parts = text.split(",").map((p) => p.trim());
  if (parts.length < 2 || parts.length > 7 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null;
  const values = parts.map((p) => BigInt(p));
  return values.every((v, i) => v >= 1n && v <= BigInt(most) && (i === 0 || v > values[i - 1]!)) ? values : null;
}

const WHOLE = /^\s*\d{1,12}\s*$/;

type Outcome = { ask: PotAsk } | { gap: Gap };

const indexOfTicker = (symbol: string) => feedsOf("devnet").findIndex(([, s]) => s === symbol);
const priceAt = (symbol: string, extra: { field?: number; direction?: Direction } = {}) => ({
  source: SubjectSource.PythPrice,
  feedIndex: indexOfTicker(symbol),
  ...extra,
});

function raceAsk(d: PotDraft, world: PotWorld, deadlineAt: bigint): Outcome {
  const rows = raceRowsOf(d.f.race);
  if (rows.length < 2 || rows.length > 4 || rows.some((r) => indexOfTicker(r.ticker) < 0)) return { gap: "tickers" };
  // A price is asked once: the program refuses a subject list that repeats a feed, and a generic refusal would not say why.
  if (new Set(rows.map((r) => r.ticker)).size !== rows.length) return { gap: "duplicate" };
  const percent = d.f.raceMode === "percent";
  const values: bigint[] = [];
  for (const row of rows) {
    const exponent = world.exponents?.[row.ticker];
    if (!percent && exponent === undefined) return { gap: "price" };
    const value = percent ? bpsOf(row.target, row.up ? MAX_BPS : MAX_DOWN_BPS) : scaled(row.target.trim(), exponent!);
    if (value === null || value <= 0n) return { gap: "targets" };
    values.push(value);
  }
  return {
    ask: {
      format: Format.Race,
      answerCount: rows.length + 1,
      subjects: rows.map((r) =>
        priceAt(r.ticker, { field: percent ? 1 : 0, direction: r.up ? Direction.Above : Direction.Below }),
      ),
      deadlineAt,
      values,
    },
  };
}

function whenAsk(d: PotDraft): Outcome {
  const bounds = datesOf(d.f.periods);
  if (!bounds) return { gap: "periods" };
  const until = dateAt(d.f.until);
  if (until === null || until <= bounds[bounds.length - 1]!) return { gap: "until" };
  const epoch = d.f.whenKind === "epoch";
  if (!WHOLE.test(d.f.whenValue) || BigInt(d.f.whenValue.trim()) < 1n) return { gap: "waits" };
  const n = BigInt(d.f.whenValue.trim());
  const values = Array<bigint>(8).fill(0n);
  bounds.forEach((b, i) => (values[i] = b));
  if (!epoch) values[7] = n;
  return {
    ask: {
      format: Format.When,
      answerCount: bounds.length + 2,
      subjects: [{ source: SubjectSource.Clock, field: epoch ? 1 : 0 }],
      deadlineAt: until,
      epochStart: epoch ? n : 0n,
      epochEnd: 0n,
      values,
    },
  };
}

function countAsk(d: PotDraft, deadlineAt: bigint): Outcome {
  const tickers = inFeedOrder([...new Set(d.tickers)], (s) => s);
  // Two edges at least, none above the number of prices: one price can never be asked.
  if (tickers.length < 2 || tickers.length > 10 || tickers.some((s) => indexOfTicker(s) < 0)) return { gap: "tickers" };
  const edges = edgesOf(d.f.edges, tickers.length);
  if (!edges) return { gap: "edges" };
  const change = d.f.minChange.trim() === "" ? 0n : bpsOf(d.f.minChange, d.f.higher ? MAX_BPS : MAX_DOWN_BPS, true);
  if (change === null) return { gap: "change" };
  const values = Array<bigint>(8).fill(0n);
  edges.forEach((e, i) => (values[i] = e));
  values[7] = change;
  return {
    ask: {
      format: Format.HowMany,
      answerCount: edges.length + 1,
      subjects: tickers.map((s) => priceAt(s)),
      deadlineAt,
      orderDesc: !d.f.higher,
      values,
    },
  };
}

function rankAsk(d: PotDraft, deadlineAt: bigint): Outcome {
  const tickers = inFeedOrder([...new Set(d.tickers)], (s) => s);
  if (tickers.length !== 3 || tickers.some((s) => indexOfTicker(s) < 0)) return { gap: "tickers" };
  return {
    ask: { format: Format.Ranking, answerCount: 6, subjects: tickers.map((s) => priceAt(s)), deadlineAt },
  };
}

/** The question a draft names against `world` in any shape, or what it lacks. */
export function askOfDraft(d: PotDraft, world: PotWorld): Outcome {
  if (d.shape === "when") return whenAsk(d);
  if (d.shape !== "race" && d.shape !== "count" && d.shape !== "rank") return askOf(d, world);
  const deadlineAt = deadlineOf(world.chain.unixTimestamp, d.days);
  if (deadlineAt === null) return { gap: "days" };
  return d.shape === "race"
    ? raceAsk(d, world, deadlineAt)
    : d.shape === "count"
      ? countAsk(d, deadlineAt)
      : rankAsk(d, deadlineAt);
}

/**
 * A race's targets read back as the opener typed them ("SOL at or above US$80", "BTC down 5%"), from the very values the preparation
 * was given and the exponents they were scaled at, so a scale error shows at the review step; `null` for any other question.
 */
export function targetsRead(ask: PotAsk, d: PotDraft, world: PotWorld | null): string | null {
  if (ask.format !== Format.Race || !ask.values) return null;
  const parts = ask.subjects.map((s, i) => {
    const row = raceRowsOf(d.f.race)[i];
    const value = ask.values![i];
    if (!row || value === undefined) return null;
    const name = feedLabel(row.ticker).replace(/\/USD$/, "");
    if (s.field === 1) return `${name} ${row.up ? "up" : "down"} ${Number(value) / 100}%`;
    const text = targetText(value, world?.exponents?.[row.ticker] ?? null);
    return text === null ? null : `${name} at or ${row.up ? "above" : "below"} ${text}`;
  });
  return parts.some((p) => p === null) ? null : parts.join(", ");
}
