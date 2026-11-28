/**
 * Purpose: the question expansion's settlement events, 57 to 63 (QUESTION-FORMATS-SPEC 1.0.5 section 9: the tally, the
 *          snapshot, an entry, the fee, the creator's share, a prize, the close), as layouts in the field order of
 *          events/pot_settle.rs and events/pot_payout.rs. Split out of ./events-questions.ts, which passed 200 lines; it
 *          spreads them back into `EVENTS_QUESTIONS`.
 * Version: 0.1.0
 * Sprint:  44 (the scaffold); 49's fix round (the split)
 */
import type { Layout } from "./layouts";

const head: Layout = [
  ["pot", "pubkey"],
  ["seq", "u64"],
];
const u64s = (names: string[]): Layout => names.map((name) => [name, "u64"] as const);
const PER_ANSWER = (name: string) => [name, { array: "u64", len: 8 }] as const;

export const EVENTS_SETTLEMENT: Record<string, { discriminator: number; layout: Layout }> = {
  PotTallied: {
    discriminator: 57,
    layout: [
      ...head,
      ["entry", "pubkey"],
      ["joins_read", "u32"],
      ["entries_tallied", "u32"],
      ...["late", "late_turbo", "weighted", "weighted_turbo"].map(PER_ANSWER),
      ["pass", "u32"],
      ["radius", "i128"],
      ...u64s(["stake_within", "stake_inside", "turbo_within", "weighted_within", "weighted_turbo_within"]),
      ["count_within", "u32"],
      ["count_inside", "u32"],
      ["count_total", "u32"],
      ["radius_b", "i128"],
      ["count_within_b", "u32"],
      ["count_inside_b", "u32"],
    ],
  },
  PotFinalized: {
    discriminator: 58,
    layout: [
      ...head,
      ...["settle_mode", "winners", "void_reason"].map((name) => [name, "u8"] as const),
      ...u64s(["early_right", "early_wrong", "weighted_right", "fee", "share", "distributable"]),
      ...u64s(["turbo_fee", "turbo_distributable", "prize_lamports"]),
      ["backstop", "bool"],
    ],
  },
  PotEntrySettled: {
    discriminator: 59,
    layout: [
      ...head,
      ["baker", "pubkey"],
      ["answer", "u8"],
      ...u64s(["paid", "turbo_paid"]),
      ["net", "i128"],
      ...u64s(["voucher_to_fee", "one_sided_fee"]),
    ],
  },
  PotFeeCollected: {
    discriminator: 60,
    layout: [...head, ...u64s(["fee", "turbo_fee", "opening_fee_kept", "house_share"])],
  },
  PotCreatorShareSettled: { discriminator: 61, layout: [...head, ["creator", "pubkey"], ["share", "u64"]] },
  PotPrizeSettled: {
    discriminator: 62,
    layout: [
      ...head,
      ["recipient", "pubkey"],
      ["sponsor", "pubkey"],
      ...u64s(["amount", "brot_part"]),
      ["returned", "bool"],
      ["opening_fee_returned", "u64"],
    ],
  },
  PotClosed: {
    discriminator: 63,
    layout: [...head, ["payer", "pubkey"], ...u64s(["pot_rent", "cake_rent", "dust", "vault_rent", "marker_rent"])],
  },
};
