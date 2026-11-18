/**
 * Purpose: the question expansion's account layouts (QUESTION-FORMATS-SPEC 1.0.2 sections 4 and 12), each in the
 *          field order of its Rust struct: the Cake and its parts, the pot and its parts, a pot entry, a pot join,
 *          R3's rules, and the config's formats section with the devnet build's wider `ConfigChanged`. The
 *          independent oracle tests/brot/idl.test.ts holds to the IDL.
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold)
 */
import type { Layout } from "./layouts";
import { CONFIG_CHANGED } from "./structs-config";

export const CAKE_CONTENT: Layout = [
  ["opens_at", "i64"],
  ["deadline_at", "i64"],
  ["epoch_start", "u64"],
  ["epoch_end", "u64"],
  ["currency", "u8"],
  ["order_desc", "bool"],
  ["line", "i128"],
  ["bounds", { array: "i128", len: 7 }],
  ["targets", { array: "i128", len: 4 }],
  ["threshold", "i128"],
  ["min_gap", "i128"],
  ["guess_min", "i128"],
  ["guess_max", "i128"],
  ["guess_step", "i128"],
  ["mint", "pubkey"],
  ["rule_hash", { bytes: 32 }],
];

export const CAKE_SUBJECT: Layout = [
  ["source", "u8"],
  ["field", "u8"],
  ["group", "u8"],
  ["direction", "u8"],
  ["account", "pubkey"],
  ["feed_id", { bytes: 32 }],
];

export const CAKE_RECORD: Layout = [
  ["baseline", "i128"],
  ["measure", "i128"],
  ["event_at", "i64"],
  ["baseline_slot", "u64"],
  ["measure_slot", "u64"],
  ["exponent", "i32"],
];

export const CAKE: Layout = [
  ["tag", "u8"],
  ["version", "u8"],
  ["bump", "u8"],
  ["format", "u8"],
  ["subject_count", "u8"],
  ["answer_count", "u8"],
  ["state", "u8"],
  ["void_reason", "u8"],
  ["flags", "u8"],
  ["owner_tag", "u8"],
  ["owner", "pubkey"],
  ["content", { struct: CAKE_CONTENT }],
  ["subjects", { array: { struct: CAKE_SUBJECT }, len: 10 }],
  ["creator", "pubkey"],
  ["payer", "pubkey"],
  ["price_grace_secs", "u32"],
  ["counter_grace_secs", "u32"],
  ["min_entry_secs", "u32"],
  ["min_window_secs", "u32"],
  ["book_hold_secs", "u32"],
  ["operators", { pubkeys: 2 }],
  ["created_at", "i64"],
  ["created_slot", "u64"],
  ["records", { array: { struct: CAKE_RECORD }, len: 10 }],
  ["recorded", "u32"],
  ["winners", "u8"],
  ["info_at", "i64"],
  ["event_at", "i64"],
  ["book_closes_at", "i64"],
  ["measured", "i128"],
  ["radius", "i128"],
  ["resolved_slot", "u64"],
  ["resolved_at", "i64"],
  ["seq", "u64"],
  ["_reserved", { bytes: 107 }],
];

const books = (name: string) => [name, { array: "u64", len: 8 }] as const;
export const POT_BOOKS: Layout = ["pool", "late", "turbo", "late_turbo", "voucher", "late_voucher", "weighted"]
  .concat("weighted_turbo")
  .map(books);
export const POT_SPONSOR: Layout = [
  ["sponsor", "pubkey"],
  ["amount", "u64"],
  ["brot_part", "u64"],
];
const u64s = (names: string[]): Layout => names.map((name) => [name, "u64"] as const);
export const POT_SNAPSHOT: Layout = u64s([
  "early_right",
  "early_wrong",
  "weighted_right",
  "distributable",
  "fee",
  "share",
  "turbo_right",
  "turbo_wrong",
  "turbo_fee",
  "turbo_distributable",
  "turbo_paid_out",
  "paid_out",
  "booked_in",
]);
export const POT_GUESS: Layout = [
  ["pass", "u32"],
  ["entries_passed", "u32"],
  ...u64s(["stake_within", "stake_inside", "turbo_within", "weighted_within", "weighted_turbo_within"]),
  ["radius_lo", "i128"],
  ["radius_hi", "i128"],
  ["radius_confirmed", "i128"],
];

export const POT: Layout = [
  ...["tag", "version", "bump", "vault_bump", "status", "settle_mode", "void_reason", "flags"].map(
    (name) => [name, "u8"] as const,
  ),
  ...["origin", "tier", "currency", "answer_count"].map((name) => [name, "u8"] as const),
  ...["creator", "payer", "cake", "mint", "question"].map((name) => [name, "pubkey"] as const),
  ...["opens_at", "entries_close_at", "deadline_at", "resolved_at", "review_ends_at", "contest_stage_ends_at"].map(
    (name) => [name, "i64"] as const,
  ),
  ["books", { struct: POT_BOOKS }],
  ...u64s(["prize_lamports", "opening_fee", "opening_brot_part"]),
  ["sponsors", { array: { struct: POT_SPONSOR }, len: 3 }],
  ...u64s(["sponsor_prize_returned", "sponsor_brot_returned"]),
  ...["fee_bps", "fee_cap_bps", "creator_share_bps", "one_sided_fee_bps", "turbo_surcharge_bps", "turbo_fee_bps"].map(
    (name) => [name, "u16"] as const,
  ),
  ["sponsor_prize_bps", "u16"],
  ["review_window_secs", "u32"],
  ["min_entry_lamports", "u64"],
  ["snapshot", { struct: POT_SNAPSHOT }],
  ...["entry_count", "entries_settled", "join_count", "joins_tallied"].map((name) => [name, "u32"] as const),
  ["first_baker", "pubkey"],
  ["guess", { struct: POT_GUESS }],
  ["seq", "u64"],
  ["contest_state", "u8"],
  ["contested_by", "pubkey"],
  ["stage_one_result", "u8"],
  ["stage_one_cursor", "u32"],
  ["_reserved", { bytes: 300 }],
];

export const POT_ENTRY: Layout = [
  ...["tag", "version", "bump", "answer"].map((name) => [name, "u8"] as const),
  ["pot", "pubkey"],
  ["baker", "pubkey"],
  ...u64s(["amount", "late", "turbo", "late_turbo", "voucher", "late_voucher", "weighted", "weighted_turbo"]),
  ["guess", "i128"],
  ["join_count", "u32"],
  ["joins_tallied", "u32"],
  ["pass", "u32"],
  ["flags", "u8"],
  ["_reserved", { bytes: 31 }],
];

export const POT_JOIN: Layout = [
  ...["tag", "version", "bump", "answer"].map((name) => [name, "u8"] as const),
  ...["entry", "pot", "baker"].map((name) => [name, "pubkey"] as const),
  ["index", "u32"],
  ["joined_at", "i64"],
  ...u64s(["joined_slot", "amount", "turbo_amount"]),
  ["flags", "u8"],
  ["usd_micros", "u64"],
  ["price_publish_time", "i64"],
  ["_reserved", { bytes: 7 }],
];

export const RULE_HASH: Layout = [["hash", { bytes: 32 }]];
export const LEDGER_RULES: Layout = [
  ...["tag", "version", "bump"].map((name) => [name, "u8"] as const),
  ["set", "bool"],
  ["ledger_poster", "pubkey"],
  ["rule_allowlist", { array: { struct: RULE_HASH }, len: 4 }],
  ["_reserved", { bytes: 28 }],
];

export const FORMATS_SECTION: Layout = [
  ["section_set", "bool"],
  ...["formats_enabled", "public_kinds", "public_sources"].map((name) => [name, "u32"] as const),
  ["fee_cap_bps", "u16"],
  ...["price_grace_secs", "counter_grace_secs", "cake_min_entry_secs", "cake_min_window_secs"].map(
    (name) => [name, "u32"] as const,
  ),
  ["subject_floors_usd", { array: "u64", len: 14 }],
  ["max_subjects", "u8"],
  ["max_answers", "u8"],
  ["price_failure_house", "bool"],
  ["_reserved", { bytes: 14 }],
];

/** The devnet build's `ConfigChanged` as the IDL types it, and as an event decodes it: the formats section last. */
export const CONFIG_CHANGED_WITH_FORMATS: Layout = [
  ["base", { struct: CONFIG_CHANGED }],
  ["formats", { struct: FORMATS_SECTION }],
];
export const CONFIG_CHANGED_DEVNET: Layout = [...CONFIG_CHANGED, ["formats", { struct: FORMATS_SECTION }]];
