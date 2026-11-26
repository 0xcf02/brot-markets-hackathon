/**
 * Purpose: what the race walk shares (Sprint 51 fix round): the seeded generator, the targets and prices of a race of three
 *          subjects (absolute or percent, one of them downward), and the model of the touch book written from the specification's
 *          rule (QUESTION-FORMATS-SPEC 1.0.5 section 6.8: the earliest provable touch wins), not from the program's `book.rs`: a
 *          touch is taken while the book is open, at or before the earliest minute taken, and earlier than its own subject's.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import type { KeyPairSigner } from "@solana/kit";

import { E8, type Feed, LIVE } from "./questions-new-kit";
import type { World } from "./setup";

type Three = "BTC" | "SOL" | "ETH";
export const FEEDS: Three[] = ["BTC", "SOL", "ETH"];
/** Absolute targets: BTC up to US$100,000, SOL down to US$100, ETH up to US$2,000; a percent race is 10% each way. */
export const ABS: Record<Three, bigint> = { BTC: 100_000n * E8, SOL: 100n * E8, ETH: 2_000n * E8 };
export const DOWN = [false, true, false];

/** A small reproducible generator (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The price of subject `s` that is at (or short of) its target, in its direction. */
export function priceFor(percent: boolean, s: number, hit: boolean): bigint {
  const f = FEEDS[s]!;
  const down = DOWN[s]!;
  if (percent) return (LIVE[f] * (down ? (hit ? 85n : 95n) : hit ? 115n : 105n)) / 100n;
  return ABS[f] + (down === hit ? -E8 : E8);
}

/** The world as seen from another fee payer: a record carries no signer, so any wallet may send it. */
export const as = (w: World, payer: KeyPairSigner): World => ({ ...w, client: { ...w.client, payer } }) as World;

/** The touch book by the specification's rule. */
export class Model {
  closes: bigint;
  info = 0n;
  best: (bigint | undefined)[] = [undefined, undefined, undefined];
  moved = 0;
  /** The first provable touch the book lacked (offered after its close, earlier than what it holds). */
  lacked?: { s: number; minute: bigint };
  /** The earliest provable touch ever offered, whenever it came. */
  earliestProvable?: bigint;
  constructor(
    deadline: bigint,
    readonly hold: bigint,
  ) {
    this.closes = deadline + 3_600n;
  }
  /** A provable touch (`valid`) of subject `s` at `minute`, offered at `clock`: whether the book takes it. */
  offer(s: number, minute: bigint, clock: bigint, valid: boolean): boolean {
    if (!valid) return false;
    if (this.earliestProvable === undefined || minute < this.earliestProvable) this.earliestProvable = minute;
    const earlier = this.best[s] === undefined || minute < this.best[s]!;
    const upTo = this.info === 0n || minute <= this.info;
    if (clock >= this.closes) {
      if (earlier && upTo && !this.lacked) this.lacked = { s, minute };
      return false;
    }
    if (!(earlier && upTo)) return false;
    if (this.info === 0n && clock + this.hold < this.closes) {
      this.closes = clock + this.hold;
      this.moved += 1;
    }
    this.info = this.info === 0n || minute < this.info ? minute : this.info;
    this.best[s] = minute;
    return true;
  }
  /** What the Cake must resolve to: the subjects at the earliest taken minute, or "none" (the last answer). */
  verdict(deadline: bigint): { winners: number; eventAt: bigint } {
    const taken = this.best.filter((x): x is bigint => x !== undefined);
    if (!taken.length) return { winners: 0b1000, eventAt: deadline };
    const first = taken.reduce((a, b) => (a < b ? a : b));
    return { winners: this.best.reduce((m, x, i) => (x === first ? m | (1 << i) : m), 0), eventAt: first };
  }
}
