/**
 * Purpose: the Pot's settlement fields in the kit's hand-written layout (Sprint 50, out of the Pot's reserve), checked
 *          against the IDL by tests/brot/idl.test.ts; spread into ./structs-questions.ts's `POT`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import type { Layout } from "./layouts";

const u64s = (names: string[]): Layout => names.map((name) => [name, "u64"] as const);

export const POT_SETTLE: Layout = [
  ...["winners", "fee_collected", "prize_settled", "creator_share_settled", "prizes_settled", "backstop"].map(
    (name) => [name, "u8"] as const,
  ),
  ["spare", { bytes: 2 }],
  ...u64s(["share_from_fee", "voucher_to_fee", "one_sided_fees", "share_reserved"]),
];
