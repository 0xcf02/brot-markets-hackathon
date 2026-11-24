/**
 * Purpose: kind 19's creation box as values (QUESTION-FORMATS-SPEC 1.0.4 sections 4.1, 6.2, 6.3 and 8.2; Sprint 47's
 *          open item 3): the closed list of shapes the program accepts (`cakeGroupLimits`, the SDK's mirror of
 *          `shape.rs` `group_limits`: a duel on two prices, on two pools' SOL per token or on pools' SOL, a line on one
 *          pool's SOL per token or on pools' SOL), a draft of one, and the `CakeQuestion` it asks: its subjects in the
 *          program's canonical order (`check_order`: group 0 led by the lower key) with `order_desc` set so the first
 *          side named is the side YES backs, the deadline on the 300 s grid, a pool question's E0 the next epoch and E1
 *          the last that starts before the deadline at the epoch's pace (`projectedStart`), F2's line in its unit.
 *          Pure; the program and `prepareCakeOpening` check everything again.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 *
 * Price subjects come only from the feeds Brot records on devnet (../cake/feeds.ts); pools are any stake pool the
 * opener names (the reviewed names are suggestions only, D-i). A size question may hold several pools a side, up to
 * the program's limits (five a group, seven in all).
 */
import { getAddressEncoder, isAddress, type Address } from "@solana/kit";
import {
  bytesToHex,
  CAKE_LIMITS,
  cakeGroupLimits,
  Currency,
  feedsOf,
  Format,
  isRefusal,
  projectedStart,
  SubjectSource,
  type CakeQuestion,
  type ChainTime,
  type EpochPace,
} from "@brot/sdk/read";

/** What the box offers: the five pairs of format and source `group_limits` accepts. */
export type CakeShape = "price-duel" | "rate-duel" | "size-duel" | "rate-line" | "size-line";

export type ShapeSpec = { shape: CakeShape; format: Format; source: SubjectSource };

export const SHAPES: readonly ShapeSpec[] = [
  { shape: "price-duel", format: Format.Duel, source: SubjectSource.PythPrice },
  { shape: "rate-duel", format: Format.Duel, source: SubjectSource.StakePoolYield },
  { shape: "size-duel", format: Format.Duel, source: SubjectSource.StakePoolSize },
  { shape: "rate-line", format: Format.OverUnder, source: SubjectSource.StakePoolYield },
  { shape: "size-line", format: Format.OverUnder, source: SubjectSource.StakePoolSize },
];

export const specOf = (shape: CakeShape): ShapeSpec => SHAPES.find((s) => s.shape === shape)!;
export const isPools = (shape: CakeShape) => specOf(shape).source !== SubjectSource.PythPrice;
export const isLine = (shape: CakeShape) => specOf(shape).format === Format.OverUnder;

/** How many subjects each side of `shape` may hold: `group_limits`, sizes capped at seven in all. */
export function sideLimits(shape: CakeShape): [number, number] {
  const s = specOf(shape);
  return cakeGroupLimits(s.format, s.source);
}

export type CakeDraft = {
  shape: CakeShape;
  /** Side A (a duel's first, the one YES backs; a line's pools): feed indexes as text, or pool addresses. */
  a: readonly string[];
  b: readonly string[];
  /** F2's line: a change in % ("1.25", "-0.5") on a rate, SOL gained ("12.5") on sizes. */
  line: string;
  /** Whole days from now to the deadline. */
  days: string;
  currency: "sol" | "usdc";
  /** 1 Loaf, 2 Batch, 3 Bakery. */
  tier: number;
};

/** Question 53 to start with: SOL (index 3 of the devnet list) against ETH (index 1), both recorded on devnet. */
export const FIRST_DRAFT: CakeDraft = {
  shape: "price-duel",
  a: ["3"],
  b: ["1"],
  line: "",
  days: "7",
  currency: "sol",
  tier: 1,
};

/** The draft moved to `shape`: its subjects and line start again (two listed prices, or empty pools). */
export const withShape = (d: CakeDraft, shape: CakeShape): CakeDraft =>
  d.shape === shape ? d : { ...d, shape, a: isPools(shape) ? [""] : ["0"], b: isPools(shape) ? [""] : ["1"], line: "" };

/** What the draft lacks before it is a question, by the field the box names. */
export type DraftGap = "sides" | "same" | "pool" | "line" | "days" | "limits";

const DAY = 86_400n;
const GRID = CAKE_LIMITS.questionGridSecs;
const keyBytes = (address: string) => bytesToHex(Uint8Array.from(getAddressEncoder().encode(address as Address)));

/** A decimal with at most `places` digits after the point, scaled to an integer; `null` for anything else. */
export function scaled(text: string, places: number): bigint | null {
  const m = /^\s*([+\-−]?)(\d{1,12})(?:[.,](\d+))?\s*$/.exec(text);
  if (!m || (m[3] ?? "").length > places) return null;
  const value = BigInt(m[2]! + (m[3] ?? "").padEnd(places, "0"));
  return m[1] === "-" || m[1] === "−" ? -value : value;
}

/** The deadline `days` whole days after `now`, raised to the 300 s grid. */
export function deadlineOf(now: bigint, days: string): bigint | null {
  if (!/^\s*\d{1,3}\s*$/.test(days) || Number(days) < 1) return null;
  const at = now + BigInt(days.trim()) * DAY;
  return ((at + GRID - 1n) / GRID) * GRID;
}

/** E0 the next epoch, E1 the last that starts before `deadline` at the pace (at most 400 epochs on), as `epochs_at_birth`. */
export function epochsFor(deadline: bigint, chain: ChainTime, pace: EpochPace): { e0: bigint; e1: bigint } {
  const e0 = chain.epoch + 1n;
  let e1 = e0;
  try {
    for (let i = 0; i < 400 && projectedStart(e1 + 1n, chain, pace) < deadline; i++) e1 += 1n;
  } catch (error) {
    if (!isRefusal(error)) throw error;
  }
  return { e0, e1 };
}

type Subject = CakeQuestion["subjects"][number];

/** The key `check_order` sorts a subject by: a feed's id, a pool's address bytes. */
const keyOf = (source: SubjectSource, value: string) =>
  source === SubjectSource.PythPrice ? (feedsOf("devnet")[Number(value)]?.[0] ?? "") : keyBytes(value);

const subjectOf = (source: SubjectSource, group: number, value: string): Subject =>
  source === SubjectSource.PythPrice
    ? { source, group, feedIndex: Number(value) }
    : { source, group, pool: value as Address };

/** One side's subjects in key order, in `group`. */
const sideOf = (source: SubjectSource, group: number, values: readonly string[]) =>
  [...values].sort((x, y) => (keyOf(source, x) < keyOf(source, y) ? -1 : 1)).map((v) => subjectOf(source, group, v));

/** What the draft lacks, or `null` when it is a question the program may check. */
export function draftGap(d: CakeDraft): DraftGap | null {
  const s = specOf(d.shape);
  const [maxA, maxB] = sideLimits(d.shape);
  const keep = (side: readonly string[]) => side.filter((v) => v.trim() !== "");
  // A line reads one side: whatever a duel left in the second is not part of it.
  const [a, b] = [keep(d.a), maxB > 0 ? keep(d.b) : []];
  if (a.length === 0 || (maxB > 0 && b.length === 0)) return "sides";
  const all = [...a, ...b];
  if (a.length > maxA || b.length > maxB) return "limits";
  if (s.source === SubjectSource.StakePoolSize && all.length > CAKE_LIMITS.poolSizeMax) return "limits";
  if (s.source !== SubjectSource.PythPrice && all.some((v) => !isAddress(v.trim()))) return "pool";
  if (new Set(all.map((v) => v.trim())).size !== all.length) return "same";
  if (isLine(d.shape) && lineOf(d) === null) return "line";
  return /^\s*\d{1,3}\s*$/.test(d.days) && Number(d.days) >= 1 ? null : "days";
}

/** F2's line in the Cake's unit: bps of the rate's change, or lamports gained; `null` when unreadable. */
export const lineOf = (d: CakeDraft): bigint | null =>
  specOf(d.shape).source === SubjectSource.StakePoolYield ? scaled(d.line, 2) : scaled(d.line, 9);

/**
 * The question the draft asks at chain time `chain` (`pace` for a pool question), or the gap that stops it. A duel's
 * side A leads group 0 when its key is the lower; otherwise B does and `order_desc` asks group 0's change strictly
 * lower, so YES is always "A more than B" and a tie is NO.
 */
export function questionOf(
  d: CakeDraft,
  chain: ChainTime,
  pace: EpochPace | null,
): { question: CakeQuestion; epochs?: { e0: bigint; e1: bigint } } | { gap: DraftGap } {
  const gap = draftGap(d);
  if (gap) return { gap };
  const s = specOf(d.shape);
  const deadlineAt = deadlineOf(chain.unixTimestamp, d.days)!;
  const [a, b] = [d.a.map((v) => v.trim()).filter(Boolean), d.b.map((v) => v.trim()).filter(Boolean)];
  const currency = d.currency === "usdc" ? Currency.Usdc : Currency.Sol;
  let subjects: Subject[];
  let orderDesc = false;
  if (s.format === Format.Duel) {
    const [sa, sb] = [sideOf(s.source, 0, a), sideOf(s.source, 0, b)];
    const lowA = keyOf(
      s.source,
      a.reduce((m, v) => (keyOf(s.source, v) < keyOf(s.source, m) ? v : m)),
    );
    const lowB = keyOf(
      s.source,
      b.reduce((m, v) => (keyOf(s.source, v) < keyOf(s.source, m) ? v : m)),
    );
    orderDesc = lowB < lowA;
    const [first, second] = orderDesc ? [sb, sa] : [sa, sb];
    subjects = [...first, ...second.map((x) => ({ ...x, group: 1 }))];
  } else subjects = sideOf(s.source, 0, a);
  const base = { format: s.format, subjects, deadlineAt, currency, orderDesc };
  if (s.source === SubjectSource.PythPrice) return { question: base };
  const epochs = pace ? epochsFor(deadlineAt, chain, pace) : { e0: chain.epoch + 1n, e1: chain.epoch + 1n };
  const line = isLine(d.shape) ? (lineOf(d) ?? 0n) : 0n;
  return { question: { ...base, epochStart: epochs.e0, epochEnd: epochs.e1, line }, epochs };
}
