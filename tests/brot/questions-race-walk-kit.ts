/**
 * Purpose: what the race walk shares (Sprint 51 fix round; Sprint 52, part B): the seeded generator, the targets and prices of a race of two
 *          to four subjects (absolute or percent, SOL downward), and the model of the whole result written from the specification, not
 *          from the program's `book.rs` or `pot_race.rs` (QUESTION-FORMATS-SPEC 1.0.5 section 6.8): a touch is taken while the book is open,
 *          at or before the earliest minute taken, earlier than its own subject's, the close lowered once by the first one; the winner is
 *          the earliest provable touch, or "none" only when every price subject is proven alive at the deadline (a liveness record made
 *          inside its window), or the race is void by the technical failures alone (a feed late or in another exponent at the deadline, a
 *          liveness record nobody made, a stale baseline).
 * Version: 0.2.0 (Sprint 52: liveness, baselines taken inside the walk, 2 to 4 subjects)
 * Sprint:  51 (fix round); 52
 */
import type { KeyPairSigner } from "@solana/kit";

import { E8, type Feed, LIVE } from "./questions-new-kit";
import type { World } from "./setup";

export const FEED_SETS: Feed[][] = [
  ["BTC", "SOL"],
  ["BTC", "SOL", "ETH"],
  ["WBTC", "BTC", "SOL", "ETH"],
];
/** Absolute targets: BTC and WBTC up to US$100,000, SOL down to US$100, ETH up to US$2,000; a percent race is 10% each way. */
export const ABS: Partial<Record<Feed, bigint>> = {
  WBTC: 100_000n * E8,
  BTC: 100_000n * E8,
  SOL: 100n * E8,
  ETH: 2_000n * E8,
};
export const isDown = (f: Feed) => f === "SOL";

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

/** The price of `feed` that is at (or short of) its target, in its direction. */
export function priceFor(percent: boolean, feed: Feed, hit: boolean): bigint {
  const down = isDown(feed);
  if (percent) return (LIVE[feed] * (down ? (hit ? 85n : 95n) : hit ? 115n : 105n)) / 100n;
  return ABS[feed]! + (down === hit ? -E8 : E8);
}

/** The world as seen from another fee payer: a record carries no signer, so any wallet may send it. */
export const as = (w: World, payer: KeyPairSigner): World => ({ ...w, client: { ...w.client, payer } }) as World;

/** What the model says `cake_resolve` does at a Clock time: it waits, voids (one of `reasons`: the failures present), or decides. */
export type Verdict =
  { kind: "wait" } | { kind: "void"; reasons: string[] } | { kind: "winners"; winners: number; eventAt: bigint };

type Live = { made: boolean; stale: boolean; changed: boolean };

/** The race by the specification's rule. */
export class Model {
  closes: bigint;
  info = 0n;
  best: (bigint | undefined)[];
  moved = 0;
  live: Live[];
  base: boolean[];
  baseStale: boolean[];
  /** The first provable touch the book lacked (offered after its close, earlier than what it holds). */
  lacked?: { s: number; minute: bigint };
  /** The earliest provable touch ever offered, whenever it came. */
  earliestProvable?: bigint;
  constructor(
    readonly n: number,
    readonly percent: boolean,
    readonly t: { opens: bigint; deadline: bigint; hold: bigint; grace: bigint },
    /** A race on Pyth prices needs every feed proven alive for "none"; a race on curves reads no price (Sprint 52). */
    readonly prices = true,
  ) {
    this.closes = t.deadline + 3_600n;
    this.best = Array.from({ length: n }, () => undefined);
    this.live = Array.from({ length: n }, () => ({ made: false, stale: false, changed: false }));
    this.base = Array.from({ length: n }, () => false);
    this.baseStale = Array.from({ length: n }, () => false);
  }
  /** A provable touch (`valid`) of subject `s` at `minute`, offered at `clock`: whether the book takes it. */
  offer(s: number, minute: bigint, clock: bigint, valid: boolean): boolean {
    if (!valid || (this.percent && !this.base[s])) return false;
    if (this.earliestProvable === undefined || minute < this.earliestProvable) this.earliestProvable = minute;
    const earlier = this.best[s] === undefined || minute < this.best[s]!;
    const upTo = this.info === 0n || minute <= this.info;
    if (clock >= this.closes) {
      if (earlier && upTo && !this.lacked) this.lacked = { s, minute };
      return false;
    }
    if (!(earlier && upTo)) return false;
    if (this.info === 0n && clock + this.t.hold < this.closes) {
      this.closes = clock + this.t.hold;
      this.moved += 1;
    }
    this.info = this.info === 0n || minute < this.info ? minute : this.info;
    this.best[s] = minute;
    return true;
  }
  /** A curve's stamp (`what` 2) of subject `s`: once per subject, at or before the deadline, inside the grace, while the book is open and not later than the earliest. */
  offerStamp(s: number, stamp: bigint, clock: bigint): boolean {
    const { deadline, grace } = this.t;
    if (stamp > deadline || clock > deadline + grace || this.best[s] !== undefined || clock >= this.closes)
      return false;
    if (this.info !== 0n && stamp > this.info) return false;
    if (this.info === 0n && clock + this.t.hold < this.closes) {
      this.closes = clock + this.t.hold;
      this.moved += 1;
    }
    this.info = this.info === 0n || stamp < this.info ? stamp : this.info;
    this.best[s] = stamp;
    return true;
  }
  /** A liveness record of subject `s` (the proof is the first update at the deadline: `fresh`, `normal` exponent): whether it is taken. */
  offerLive(s: number, clock: bigint, p: { fresh: boolean; normal: boolean }): boolean {
    const inside = clock >= this.t.deadline && clock <= this.t.deadline + this.t.grace;
    // A percent race's liveness needs the subject's baseline first (its exponent), and is made once.
    if (!inside || this.live[s]!.made || (this.percent && !this.base[s])) return false;
    this.live[s] = { made: true, stale: !p.fresh, changed: !p.normal };
    return true;
  }
  /** A percent baseline of the subjects in `named`, proven at the opening's minute: whether it is taken (all or none). */
  offerBase(named: number[], clock: bigint, fresh: boolean): boolean {
    const inside = clock >= this.t.opens && clock <= this.t.opens + this.t.grace;
    if (!this.percent || !inside || named.some((s) => this.base[s])) return false;
    for (const s of named) {
      this.base[s] = true;
      this.baseStale[s] = !fresh;
    }
    return true;
  }
  /** `recorded` as the Cake keeps it: bit `2 s` a baseline, `2 s + 1` a touch. */
  get recorded(): number {
    return this.best.reduce(
      (m, x, i) => m | (this.base[i] ? 1 << (2 * i) : 0) | (x !== undefined ? 1 << (2 * i + 1) : 0),
      0,
    );
  }
  masks() {
    const bits = (f: (l: Live) => boolean) => this.live.reduce((m, l, i) => (f(l) ? m | (1 << i) : m), 0);
    return { made: bits((l) => l.made), stale: bits((l) => l.stale), changed: bits((l) => l.changed) };
  }
  /** What `cake_resolve` does at `clock` (module documentation). */
  verdict(clock: bigint): Verdict {
    const { deadline, grace, opens } = this.t;
    if (this.percent) {
      if (this.baseStale.some(Boolean)) return { kind: "void", reasons: ["StaleFeed"] };
      if (this.base.some((b) => !b))
        return clock > opens + grace ? { kind: "void", reasons: ["MissedWindow"] } : { kind: "wait" };
    }
    if (clock < this.closes) return { kind: "wait" };
    const taken = this.best.filter((x): x is bigint => x !== undefined);
    if (taken.length) {
      const first = taken.reduce((a, b) => (a < b ? a : b));
      return {
        kind: "winners",
        winners: this.best.reduce((m, x, i) => (x === first ? m | (1 << i) : m), 0),
        eventAt: first,
      };
    }
    if (!this.prices) return { kind: "winners", winners: 1 << this.n, eventAt: deadline };
    const reasons: string[] = [];
    if (this.live.some((l) => l.stale)) reasons.push("StaleFeed");
    if (this.live.some((l) => l.changed)) reasons.push("ExponentChanged");
    if (this.live.some((l) => !l.made) && clock > deadline + grace) reasons.push("MissedWindow");
    if (reasons.length) return { kind: "void", reasons };
    if (this.live.some((l) => !l.made)) return { kind: "wait" };
    return { kind: "winners", winners: 1 << this.n, eventAt: deadline };
  }
}
