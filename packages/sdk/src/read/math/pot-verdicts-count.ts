/**
 * Purpose: the results of F10 and F11 as the program's `cake_resolve` computes them (QUESTION-FORMATS-SPEC 1.0.6 sections 6.10 and 6.11):
 *          how many (the subjects whose change is past M strictly, by cross-multiplication; the count's range; on DBC stamps, the
 *          curves with a recorded stamp) and a ranking (every order consistent with the changes wins, so tied subjects make several
 *          win). Mirrors programs/brot-markets/src/instructions/cakes/pot_count.rs, held to its source by
 *          tests/sdk/contract-pot-new.test.ts (rust-bodies-pinned-51.ts) and to the binary by tests/sdk/pot-verdict-parity.test.ts.
 * Version: 0.1.0
 * Sprint:  51 (lane qw; split from ./pot-verdicts.ts in the fix round)
 */
import { usedSubjects } from "../cake";
import { CAKE_RESOLVE_LIMIT_SECS } from "../cake-judge";
import { VoidReason } from "../../idl/generated/types";
import { bit, measured, NOT_YET, voided, winners, type Judged, type PotJudged } from "./pot-verdicts-base";

/** `pot_count::range_of`: the one answer of a count: how many count-range edges are at or below it. */
function rangeOf(cake: Judged, met: number): number | null {
  const edges = cake.answerCount - 1;
  if (edges < 0) return null;
  const below = cake.content.bounds.slice(0, edges).filter((e) => BigInt(e) <= BigInt(met)).length;
  return below < 8 ? bit(below) : null;
}

/** The ratio `measure / baseline` is readable: the baseline above zero (`ratio_readable`). */
const readable = (baseline: bigint) => baseline > 0n;

/** `pot_count::count_winners`: F10 on prices: the range of the number of subjects past M strictly; `null` for an unreadable record. */
export function countWinners(cake: Judged): number | null {
  const down = cake.content.orderDesc;
  const m = BigInt(cake.content.threshold);
  const factor = down ? 10_000n - m : 10_000n + m;
  let met = 0;
  for (let i = 0; i < usedSubjects(cake).length; i++) {
    const record = cake.records[i];
    if (!record || !readable(record.baseline)) return null;
    const [now, line] = [record.measure * 10_000n, record.baseline * factor];
    if (down ? now < line : now > line) met += 1;
  }
  return rangeOf(cake, met);
}

/** The six orders of three subjects, in lexicographic order (`pot_count::ORDERS`). */
export const ORDERS: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

/** `pot_count::rank_winners`: F11: every order consistent with the subjects' changes, one bit each; `null` for an unreadable record. */
export function rankWinners(cake: Judged): number | null {
  const lowestFirst = cake.content.orderDesc;
  const change = (i: number): [bigint, bigint] | null => {
    const r = cake.records[i];
    return r && readable(r.baseline) ? [r.baseline, r.measure] : null;
  };
  const before = (a: number, b: number): boolean | null => {
    const [ca, cb] = [change(a), change(b)];
    if (!ca || !cb) return null;
    const [lhs, rhs] = [ca[1] * cb[0], cb[1] * ca[0]];
    return lowestFirst ? lhs <= rhs : lhs >= rhs;
  };
  let mask = 0;
  for (const [index, [x, y, z]] of ORDERS.entries()) {
    const [xy, yz] = [before(x, y), before(y, z)];
    if (xy === null || yz === null) return null;
    if (xy && yz) mask |= bit(index);
  }
  return mask;
}

/** `pot_count::judge_stamp_count`: F10 on DBC stamps: the range of the number of curves with a recorded stamp. */
export function stampCountVerdict(cake: Judged, now: bigint): PotJudged {
  const deadline = cake.content.deadlineAt;
  if (now > deadline + BigInt(CAKE_RESOLVE_LIMIT_SECS)) return voided(VoidReason.MissedWindow);
  const count = usedSubjects(cake).length;
  const has = (i: number) => measured(cake, i);
  const over = now > deadline + BigInt(cake.priceGraceSecs);
  if (!over && !Array.from({ length: count }, (_, i) => has(i)).every(Boolean)) return NOT_YET;
  const range = rangeOf(cake, Array.from({ length: count }, (_, i) => i).filter(has).length);
  return range === null ? voided(VoidReason.UnreadableAccount) : winners(range);
}
