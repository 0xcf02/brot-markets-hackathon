/**
 * Purpose: the argument layouts of instructions 53 to 79 (QUESTION-FORMATS-SPEC 1.0.3 sections 5.1 and 8.2), each in
 *          the field order of its Rust struct (instructions/cakes/arguments.rs, instructions/pots/arguments.rs,
 *          admin/set_ledger.rs; 78's is the formats section), for the stub table and the IDL check.
 * Version: 0.2.0 (Sprint 47: `cake_create` takes the compact content, section 8.2's route; 0.1.0, Sprint 44)
 * Sprint:  44 (the question expansion's scaffold); 47
 */
import type { Layout } from "./layouts";
import { CAKE_CONTENT, RULE_HASH } from "./structs-questions";

export const SUBJECT_ARG: Layout = ["source", "field", "group", "direction", "feed_index"].map(
  (name) => [name, "u8"] as const,
);

/** A pot question's compact content (`PotContent`, 153 bytes): the program adds `opens_at` and the currency. */
export const POT_CONTENT: Layout = [
  ["deadline_at", "i64"],
  ["epoch_start", "u64"],
  ["epoch_end", "u64"],
  ["order_desc", "bool"],
  ["values", { array: "i128", len: 8 }],
];
/** `PotQuestion`, 206 bytes: what both pot openings name. */
export const POT_QUESTION: Layout = [
  ["format", "u8"],
  ["subject_count", "u8"],
  ["answer_count", "u8"],
  ["content", { struct: POT_CONTENT }],
  ["subjects", { array: { struct: SUBJECT_ARG }, len: 10 }],
];
const question: Layout = [["asked", { struct: POT_QUESTION }]];

/** A two-answer question's compact content (`CompactContent`, 122 bytes): the program adds `opens_at`. */
export const COMPACT_CONTENT: Layout = [
  ["deadline_at", "i64"],
  ["epoch_start", "u64"],
  ["epoch_end", "u64"],
  ["currency", "u8"],
  ["order_desc", "bool"],
  ["line", "i128"],
  ["min_gap", "i128"],
  ["mint", "pubkey"],
  ["rule_hash", { bytes: 32 }],
];

export const CAKE_CREATE_ARGS: Layout = [
  ["format", "u8"],
  ["subject_count", "u8"],
  ["answer_count", "u8"],
  ["content", { struct: COMPACT_CONTENT }],
  ["subjects", { array: { struct: SUBJECT_ARG }, len: 10 }],
  ["operators", { pubkeys: 2 }],
];
export const CAKE_RECORD_ARGS: Layout = [
  ["what", "u8"],
  ["subjects", "u16"],
  ["at", "i64"],
];
/** 69 `pot_guess_recount` (Sprint 53, the pair pass): the caller's claim for the next pass. */
export const POT_GUESS_RECOUNT_ARGS: Layout = [["radius", "i128"]];
export const CAKE_RESOLVE_ARGS: Layout = [["radius", "i128"]];
export const LEDGER_POST_ARGS: Layout = [
  ["rule_hash", { bytes: 32 }],
  ["from_slot", "u64"],
  ["to_slot", "u64"],
  ["totals", { array: "i128", len: 2 }],
  ["crossed", "bool"],
  ["crossing_slot", "u64"],
  ["crossing_time", "i64"],
  ["data_hash", { bytes: 32 }],
];

export const POT_OPEN_ARGS: Layout = [
  ...question,
  ["origin", "u8"],
  ["tier", "u8"],
  ["currency", "u8"],
  ["max_lamports", "u64"],
  ["expected_params_version", "u32"],
];
export const HOUSE_POT_OPEN_ARGS: Layout = [
  ...question,
  ["currency", "u8"],
  ["expected_params_version", "u32"],
  ["operators", { pubkeys: 2 }],
];
export const POT_JOIN_ARGS: Layout = [
  ["answer", "u8"],
  ["amount", "u64"],
  ["min_return_bps", "u32"],
  ["expected_entry_total", "u64"],
  ["max_turbo_lamports", "u64"],
  ["guess", "i128"],
];
export const POT_VOUCHER_JOIN_ARGS: Layout = [
  ["answer", "u8"],
  ["min_return_bps", "u32"],
  ["expected_entry_total", "u64"],
  ["max_turbo_lamports", "u64"],
  ["guess", "i128"],
];
export const POT_ADD_PRIZE_ARGS: Layout = [
  ["usd", "u64"],
  ["max_lamports", "u64"],
  ["expected_params_version", "u32"],
];
export const POT_VOID_ARGS: Layout = [
  ["reason", "u8"],
  ["note_hash", { bytes: 32 }],
];
export const POT_OPEN_CONTEST_ARGS: Layout = [["stage", "u8"]];
export const POT_DECIDE_ARGS: Layout = [
  ["decision", "u8"],
  ["void_reason", "u8"],
  ["note_hash", { bytes: 32 }],
];
export const LEDGER_RULES_ARGS: Layout = [
  ["ledger_poster", "pubkey"],
  ["rule_allowlist", { array: { struct: RULE_HASH }, len: 4 }],
];
