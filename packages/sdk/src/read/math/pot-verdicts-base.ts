/**
 * Purpose: what the four formats' result mirrors share (read/math/pot-verdicts.ts and ./pot-verdicts-count.ts): a verdict (`NotYet`, a `Void`
 *          with its reason, or the `Winners` as an answer mask), the Cake fields a verdict reads, and the small helpers of the program's
 *          `pot_new.rs`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw; split from ./pot-verdicts.ts in the fix round)
 */
import type { Cake } from "../../idl/generated/accounts";
import { VoidReason } from "../../idl/generated/types";
import { hasBit, recordBit } from "../cake";
import { QUESTION_CONSTANTS } from "../questions-constants";

export type PotJudged = { kind: "NotYet" } | { kind: "Void"; reason: VoidReason } | { kind: "Winners"; mask: number };

/** A Clock read past its target by more than this many slots (about 35 s) is late (`CLOCK_LATE_SLOTS`, section 3.4). */
export const CLOCK_LATE_SLOTS = BigInt(QUESTION_CONSTANTS.CLOCK_LATE_SLOTS);

export const winners = (mask: number): PotJudged => ({ kind: "Winners", mask });
export const voided = (reason: VoidReason): PotJudged => ({ kind: "Void", reason });
export const NOT_YET: PotJudged = { kind: "NotYet" };
const U8 = 0xff;
export const bit = (n: number) => (n < 8 ? 1 << n : 0) & U8;

export type Judged = Pick<
  Cake,
  | "format"
  | "subjects"
  | "subjectCount"
  | "answerCount"
  | "content"
  | "records"
  | "recorded"
  | "reserved"
  | "infoAt"
  | "bookClosesAt"
  | "priceGraceSecs"
  | "counterGraceSecs"
>;

export const measured = (cake: Judged, i: number) => hasBit(cake.recorded, recordBit(i, "measure"));
