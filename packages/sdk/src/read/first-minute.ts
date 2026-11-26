/**
 * Purpose: the first minute a race's touch may name (QUESTION-FORMATS-SPEC 1.0.6 section 3.4; lane qp's final fix round), the SDK's mirror of
 *          programs/brot-markets/src/instructions/cakes/record_touch.rs `first_minute`: the first whole minute at or after the Cake's creation
 *          (`ceil(created_at / 60) * 60`). The pot's `opens_at` is floored to the minute, so the minute it names may lie up to 59 s before
 *          the Cake existed, and a price from before the pot is no touch of it; an earlier minute is `RecordOutOfWindow`, in a record and in
 *          stage 1's search alike. A percent race's baseline stays at the floored opening minute.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import type { Cake } from "../idl/generated/accounts";

const MINUTE = 60n;

/** `record_touch::first_minute`: `(created_at + 59) div_euclid 60 * 60`. */
export const firstTouchMinute = (cake: Pick<Cake, "createdAt">): bigint => {
  const n = cake.createdAt + MINUTE - 1n;
  return n - (((n % MINUTE) + MINUTE) % MINUTE);
};
