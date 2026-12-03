/**
 * Purpose: the results of a Cake on counters as the program's `cake_resolve` computes them, from the Cake alone (QUESTION-FORMATS-SPEC 1.0.6
 *          sections 3.2, 3.4, 6.3, 6.4, 6.7 and 6.11; Sprint 54, questions 56, 61, 62, 67, 70, 81 and 100): a subject's growth (its measure
 *          less its baseline, both whole token units of one mint), F4's winners (the pools with the greatest growth, every tie, or the last
 *          answer "none grew"), F11's (every order consistent with the growths), F7's measured value, and kind 19's duel and line on the
 *          same counters (the summed growth of a basket against the other's or the line; a counter that fell is no reading and voids the
 *          Cake `UnreadableAccount`, a stake pool's size may fall). Mirrors programs/brot-markets/src/instructions/cakes/pot_counters.rs
 *          (`reads_counters`, `growth`, `measured_of`, `choice`, `rank`, `judge`) and outcome.rs (`counter_fell`, `decide` on a counter, the
 *          duel's `judge` around it). tests/sdk/rust-bodies-pinned-55.ts pins each body; tests/sdk/counter-verdict-parity.test.ts holds them
 *          to the binary.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 */
import { Format, VoidReason } from "../../idl/generated/types";
import { hasBit, recordBit, usedSubjects } from "../cake";
import { cakeLapsed, CAKE_RESOLVE_LIMIT_SECS } from "../cake-judge";
import { isCounterSource } from "../chain/counters";
import { ORDERS } from "./pot-verdicts-count";
import { NOT_YET, voided, winners, type Judged, type PotJudged } from "./pot-verdicts-base";

const I128_MAX = (1n << 127n) - 1n;
const I128_MIN = -(1n << 127n);
/** `checked_*`: a value past an i128 is no value (`None`). */
const inRange = (v: bigint): bigint | null => (v >= I128_MIN && v <= I128_MAX ? v : null);

/** `pot_counters::reads_counters`: the Cake's first subject is a counter. */
export const readsCounters = (cake: Pick<Judged, "subjects" | "subjectCount">): boolean => {
  const first = usedSubjects(cake)[0];
  return first !== undefined && isCounterSource(first.source);
};

/** `pot_counters::growth`: subject `i`'s measure less its baseline; `null` for a record that is not there or a counter that fell. */
export function counterGrowth(cake: Pick<Judged, "records">, i: number): bigint | null {
  const record = cake.records[i];
  if (record === undefined) return null;
  const grown = inRange(record.measure - record.baseline);
  return grown !== null && grown >= 0n ? grown : null;
}

/** `pot_counters::measured_of`: F7's measured value on a counter, the first subject's growth (any other Cake's is its one measure). */
export function counterMeasuredOf(cake: Pick<Judged, "records" | "subjects" | "subjectCount">): bigint | null {
  return readsCounters(cake) ? counterGrowth(cake, 0) : (cake.records[0]?.measure ?? null);
}

/** `pot_counters::choice`: F4's winners as an answer mask: the greatest growth's pools, or the last answer when none grew. */
export function counterChoice(growths: readonly bigint[]): number | null {
  if (growths.length === 0) return null;
  const best = growths.reduce((a, b) => (a > b ? a : b));
  // `1_u8.checked_shl(n)` is `Some` for any n below 8 (the shift amount), and its bits past the byte are lost, not refused.
  if (best === 0n) return growths.length < 8 ? 1 << growths.length : null;
  let mask = 0;
  for (const [i, g] of growths.entries()) {
    if (i >= 8) return null;
    if (g === best) mask |= 1 << i;
  }
  return mask;
}

/** `pot_counters::rank`: F11's winners: every order whose pools are in growth order, highest first or lowest first (`order_desc`). */
export function counterRank(growths: readonly bigint[], lowestFirst: boolean): number | null {
  let mask = 0;
  for (const [index, [x, y, z]] of ORDERS.entries()) {
    const [a, b, c] = [growths[x!], growths[y!], growths[z!]];
    if (a === undefined || b === undefined || c === undefined) return null;
    const sorted = (p: bigint, q: bigint) => (lowestFirst ? p <= q : p >= q);
    if (sorted(a, b) && sorted(b, c)) mask |= 1 << index;
  }
  return mask;
}

/**
 * The part of `judge` (a pot's, `pot_counters::judge`; a duel's, `outcome::judge`) before the winners: the backstop (`MissedWindow`), then each
 * missing measure (a counter's baseline is read at birth): once the grace has passed `MissedWindow`, inside it not yet.
 */
export function beforeWinners(cake: Judged, now: bigint, epoch: bigint): PotJudged | null {
  if (now > cake.content.deadlineAt + BigInt(CAKE_RESOLVE_LIMIT_SECS)) return voided(VoidReason.MissedWindow);
  const subjects = usedSubjects(cake);
  const missing = subjects.some((_, i) => !hasBit(cake.recorded, recordBit(i, "measure")));
  if (!missing) return null;
  const first = subjects[0];
  const lapse = first !== undefined && cakeLapsed(cake, first.source, "measure", now, epoch);
  return lapse ? voided(VoidReason.MissedWindow) : NOT_YET;
}

/** `pot_counters::judge`: a pot's result on counters (F4, F11, F7) at `now`, in epoch `epoch`. */
export function counterPotVerdict(cake: Judged, now: bigint, epoch: bigint): PotJudged {
  const early = beforeWinners(cake, now, epoch);
  if (early !== null) return early;
  const subjects = usedSubjects(cake);
  const growths: bigint[] = [];
  for (const i of subjects.keys()) {
    const g = counterGrowth(cake, i);
    if (g === null) return voided(VoidReason.UnreadableAccount);
    growths.push(g);
  }
  // `Format::Guess => Some(1)`: F7 has its one answer, and the radius pass sorts out its entries.
  const mask =
    cake.format === Format.MultipleChoice
      ? counterChoice(growths)
      : cake.format === Format.Ranking
        ? counterRank(growths, cake.content.orderDesc)
        : cake.format === Format.Guess
          ? 1
          : null;
  return mask === null ? voided(VoidReason.UnreadableAccount) : winners(mask);
}

/**
 * `outcome::decide` on counters: a duel's YES (group 0's summed growth strictly greater, or strictly lower under `order_desc`; a tie is NO)
 * or a line's (the summed growth of group 0 at or above it); `null` for a counter that fell (`counter_fell`: no group nets a fall against
 * a rise), for an overflow or for a format a counter does not decide.
 */
export function counterDecide(cake: Judged): boolean | null {
  const used = usedSubjects(cake);
  const sum = (group: number): bigint | null => {
    let total = 0n;
    for (const [i, s] of used.entries()) {
      if (s.group !== group) continue;
      const record = cake.records[i];
      const grown = record === undefined ? null : inRange(record.measure - record.baseline);
      if (grown === null || grown < 0n) return null;
      const next = inRange(total + grown);
      if (next === null) return null;
      total = next;
    }
    return total;
  };
  const [a, b] = [sum(0), sum(1)];
  if (cake.format === Format.Duel) {
    if (a === null || b === null) return null;
    return cake.content.orderDesc ? a < b : a > b;
  }
  if (cake.format === Format.OverUnder) return a === null ? null : a >= BigInt(cake.content.line);
  return null;
}

/** A kind 19 Cake on counters at `now`: the backstop, the missing measures, then the duel's or the line's YES (answer bit 1) or NO (2). */
export function counterCakeVerdict(cake: Judged, now: bigint, epoch: bigint): PotJudged {
  const early = beforeWinners(cake, now, epoch);
  if (early !== null) return early;
  const yes = counterDecide(cake);
  return yes === null ? voided(VoidReason.UnreadableAccount) : winners(yes ? 1 : 2);
}
