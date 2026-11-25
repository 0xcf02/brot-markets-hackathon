/**
 * Purpose: the question expansion's events, 45 to 65 (QUESTION-FORMATS-SPEC 1.0.2 section 9), as layouts in the
 *          field order of events/cake.rs, events/pot.rs, events/pot_settle.rs and events/ledger.rs. ./events.ts
 *          spreads them into `EVENTS`; tests/brot/idl.test.ts holds each to its IDL type.
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold: nothing emits them yet)
 */
import type { Layout } from "./layouts";
import { RULE_HASH } from "./structs-questions";

const head: Layout = [
  ["pot", "pubkey"],
  ["seq", "u64"],
];
const cake: Layout = [
  ["cake", "pubkey"],
  ["owner", "pubkey"],
  ["seq", "u64"],
];
const u64s = (names: string[]): Layout => names.map((name) => [name, "u64"] as const);
const BRIEF: Layout = [
  ["source", "u8"],
  ["field", "u8"],
  ["key", { bytes: 32 }],
];
const PER_ANSWER = (name: string) => [name, { array: "u64", len: 8 }] as const;

export const EVENTS_QUESTIONS: Record<string, { discriminator: number; layout: Layout }> = {
  CakeCreated: {
    discriminator: 45,
    layout: [
      ...cake,
      ["content_hash", { bytes: 32 }],
      ...["format", "subject_count", "answer_count", "flags"].map((name) => [name, "u8"] as const),
      ["payer", "pubkey"],
      ["opens_at", "i64"],
      ["deadline_at", "i64"],
      ["subjects", { array: { struct: BRIEF }, len: 10 }],
      ["birth_values", { array: "i128", len: 10 }],
      ["birth_slot", "u64"],
    ],
  },
  CakeReleased: {
    discriminator: 46,
    layout: [
      ["cake", "pubkey"],
      ["payer", "pubkey"],
      ["lamports", "u64"],
    ],
  },
  PotOpened: {
    discriminator: 47,
    layout: [
      ...head,
      ["cake", "pubkey"],
      ["content_hash", { bytes: 32 }],
      ...["format", "subject_count", "answer_count", "origin", "tier", "currency", "flags"].map(
        (name) => [name, "u8"] as const,
      ),
      ["opener", "pubkey"],
      ...u64s(["prize_lamports", "opening_fee"]),
      ...["opens_at", "entries_close_at", "deadline_at"].map((name) => [name, "i64"] as const),
      ["birth_values", { array: "i128", len: 10 }],
      ["birth_slot", "u64"],
      ["question_key", { bytes: 32 }],
      ...["fee_bps", "fee_cap_bps", "creator_share_bps", "one_sided_fee_bps", "turbo_surcharge_bps"].map(
        (name) => [name, "u16"] as const,
      ),
      ...["turbo_fee_bps", "sponsor_prize_bps"].map((name) => [name, "u16"] as const),
      ...["review_window_secs", "contest_stage1_secs", "contest_stage2_secs"].map((name) => [name, "u32"] as const),
      ...u64s(["min_entry_lamports", "opening_usd"]),
      ["opening_price", "i64"],
      ["opening_price_exponent", "i32"],
      ["opening_price_publish_time", "i64"],
    ],
  },
  PotJoined: {
    discriminator: 48,
    layout: [
      ...head,
      ["baker", "pubkey"],
      ["answer", "u8"],
      ["flags", "u8"],
      ["index", "u32"],
      ["guess", "i128"],
      ...u64s(["amount", "turbo_amount", "usd_micros"]),
      ["price_publish_time", "i64"],
      ["joined_at", "i64"],
      ["entry_total", "u64"],
      ["is_first", "bool"],
      ["answer_pool", "u64"],
      ["joined_slot", "u64"],
    ],
  },
  PotPrizeAdded: {
    discriminator: 49,
    layout: [
      ...head,
      ["sponsor", "pubkey"],
      ...u64s(["amount", "brot_part", "usd"]),
      ["is_creator", "bool"],
      ["sponsors_taken", "u8"],
      ["price", "i64"],
      ["exponent", "i32"],
      ["publish_time", "i64"],
    ],
  },
  CakeRecorded: {
    discriminator: 50,
    layout: [
      ...cake,
      ["what", "u8"],
      ["subjects", "u16"],
      ["recorded", "u32"],
      ["values", { array: "i128", len: 10 }],
      ["slots", { array: "u64", len: 10 }],
      ["times", { array: "i64", len: 10 }],
      ["exponents", { array: "i32", len: 10 }],
      ["info_at", "i64"],
    ],
  },
  CakeResolved: {
    discriminator: 51,
    layout: [
      ...cake,
      ...["state", "winners", "void_reason"].map((name) => [name, "u8"] as const),
      ["info_at", "i64"],
      ["event_at", "i64"],
      ["measured", "i128"],
      ["radius", "i128"],
      ["resolved_at", "i64"],
      ["resolved_slot", "u64"],
    ],
  },
  PotConfirmed: { discriminator: 52, layout: [...head, ["signer", "pubkey"]] },
  PotVoided: {
    discriminator: 53,
    layout: [...head, ["signer", "pubkey"], ["void_reason", "u8"], ["note_hash", { bytes: 32 }]],
  },
  PotContestOpened: {
    discriminator: 54,
    layout: [...head, ["signer", "pubkey"], ["stage", "u8"], ["stage_ends_at", "i64"]],
  },
  PotReread: {
    discriminator: 55,
    layout: [
      ...head,
      ["from", "u32"],
      ["count", "u32"],
      ["agreed", "bool"],
      ["contest_stage", "u8"],
      ["done", "bool"],
      ["stage_ends_at", "i64"],
    ],
  },
  PotContestDecided: {
    discriminator: 56,
    layout: [...head, ["signer", "pubkey"], ["decision", "u8"], ["void_reason", "u8"], ["note_hash", { bytes: 32 }]],
  },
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
    ],
  },
  PotFinalized: {
    discriminator: 58,
    layout: [
      ...head,
      ...["settle_mode", "winners", "void_reason"].map((name) => [name, "u8"] as const),
      ...u64s(["early_right", "early_wrong", "weighted_right", "fee", "share", "distributable"]),
      ...u64s(["turbo_fee", "turbo_distributable", "prize_lamports"]),
    ],
  },
  PotEntrySettled: {
    discriminator: 59,
    layout: [...head, ["baker", "pubkey"], ["answer", "u8"], ...u64s(["paid", "turbo_paid"]), ["net", "i128"]],
  },
  PotFeeCollected: { discriminator: 60, layout: [...head, ...u64s(["fee", "turbo_fee"])] },
  PotCreatorShareSettled: { discriminator: 61, layout: [...head, ["creator", "pubkey"], ["share", "u64"]] },
  PotPrizeSettled: {
    discriminator: 62,
    layout: [
      ...head,
      ["recipient", "pubkey"],
      ["sponsor", "pubkey"],
      ...u64s(["amount", "brot_part"]),
      ["returned", "bool"],
    ],
  },
  PotClosed: {
    discriminator: 63,
    layout: [...head, ["payer", "pubkey"], ...u64s(["pot_rent", "cake_rent", "dust"])],
  },
  PotCancelled: {
    discriminator: 64,
    layout: [...head, ["canceller", "pubkey"], ["origin", "u8"], ["credit_burned", "bool"], ["valve_released", "bool"]],
  },
  LedgerRulesSet: {
    discriminator: 65,
    layout: [
      ["signer", "pubkey"],
      ["ledger_poster", "pubkey"],
      ["rule_allowlist", { array: { struct: RULE_HASH }, len: 4 }],
    ],
  },
};
