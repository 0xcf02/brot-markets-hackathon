/**
 * Purpose: a ladder and a breakout from one campaign (catalogue V2 and P5, "Planned, the site only"): the same
 *          question at further targets (5% and 10% beyond this one, on its side) and the other way (the same distance
 *          on the other side of the value now), each a prefilled link to the creation box with the same asset or pool,
 *          direction and deadline. Each rung is its own campaign, opened and paid as any other: a link only fills the
 *          box, and the program checks every rule again when the creator signs. For the price and pool-average kinds,
 *          whose targets have a side. Pure.
 * Version: 0.1.0
 * Sprint:  catalogue V2 and P5 (2026-11-11, Ronaldo: "pode seguir com tudo")
 */
import { poolPriceText, type PoolUnit } from "../campaigns/pool-unit";

export type LadderOf = {
  kind: "price" | "average";
  above: boolean;
  target: bigint;
  /** The price kind's feed exponent; unused by the pool kind. */
  exponent: number;
  /** The price kind's feed id in hex, or the pool-average kind's pool. */
  subject: string;
  /** The value read now, in the target's units, when the page has it. */
  now: bigint | null;
  deadlineAt: bigint;
  /** The pool kind's unit, once its pool is read (no rung before). */
  unit?: PoolUnit | null;
};

export type Rung = { kind: "further" | "other-way"; above: boolean; text: string; href: string };

const STEPS_BPS = [500n, 1_000n] as const;

/** A price as the box takes it: 2 decimals from 1 up, 6 significant digits below, no grouping. */
export function priceInput(raw: bigint, exponent: number): string {
  const value = Number(raw) * 10 ** exponent;
  const options = value < 1 ? { maximumSignificantDigits: 6 } : { maximumFractionDigits: 2 };
  return new Intl.NumberFormat("en-US", { ...options, useGrouping: false }).format(value);
}

function textOf(o: LadderOf, raw: bigint): string | null {
  if (raw <= 0n) return null;
  if (o.kind === "price") return priceInput(raw, o.exponent);
  return o.unit ? poolPriceText(raw, o.unit).replace(/,/g, "") : null;
}

function href(o: LadderOf, above: boolean, text: string): string {
  const query = new URLSearchParams(
    o.kind === "price" ? { t: "price-touch", feed: o.subject } : { t: "pool-average", account: o.subject },
  );
  query.set("dir", above ? "above" : "below");
  query.set("target", text);
  query.set("deadline", o.deadlineAt.toString());
  return `/open?${query.toString()}`;
}

/** The rungs: two further on this side, then the other way when the value now is known. */
export function rungsOf(o: LadderOf): Rung[] {
  const out: Rung[] = [];
  for (const bps of STEPS_BPS) {
    const raw = o.above ? (o.target * (10_000n + bps)) / 10_000n : (o.target * (10_000n - bps)) / 10_000n;
    const text = textOf(o, raw);
    if (text) out.push({ kind: "further", above: o.above, text, href: href(o, o.above, text) });
  }
  if (o.now !== null && o.now > 0n) {
    const mirrored = 2n * o.now - o.target;
    const text = textOf(o, mirrored);
    if (text) out.push({ kind: "other-way", above: !o.above, text, href: href(o, !o.above, text) });
  }
  return out;
}

/** Campaigns that ask the same question at another target: same kind, account and deadline. */
export const siblingsOf = <C extends { kind: string; metricAccount: string; deadlineAt: bigint | null; address: string }>(
  cards: readonly C[],
  self: { kind: string; metricAccount: string; deadlineAt: bigint; address: string },
): C[] =>
  cards.filter(
    (c) =>
      c.kind === self.kind &&
      c.metricAccount === self.metricAccount &&
      c.deadlineAt === self.deadlineAt &&
      c.address !== self.address,
  );
