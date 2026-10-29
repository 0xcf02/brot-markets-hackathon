/**
 * Purpose: the program's structs as layouts: accounts (Campaign, Entry, Join), instruction arguments and events,
 *          each in the field order of its Rust struct; the config's in ./structs-config.ts.
 * Version: 0.1.0 (Sprint 23: the v2 layouts, 1,024, 192 and 160 bytes, every v1 field at its v1 offset; the
 *          campaign's `creator_is_team` becomes `origin`)
 * Sprint:  02 (pot core on Pinocchio); Sprint 03 adds `epoch`, `params_version` and the opening's
 *          `epoch` and `expected_params_version`, frozen at its opening; the scaffold of Sprints 14–15
 *          (2026-10-13) turns the Campaign's last reserve into `sealed_fees_open` (its new layouts are in
 *          structs-14-15.ts); 23 (v2)
 */
import type { Layout } from "./layouts";
import { CAMPAIGN_V5, ENTRY_V5, JOIN_V5 } from "./structs-v5";

export { CREATION_PARAMS, GLOBAL_CONFIG, INITIALIZE_CONFIG_ARGS } from "./structs-config";

export const CAMPAIGN: Layout = [
  ["tag", "u8"],
  ["version", "u8"],
  ["bump", "u8"],
  ["vault_bump", "u8"],
  ["kind", "u8"],
  ["direction", "u8"],
  ["status", "u8"],
  ["outcome", "u8"],
  ["settle_mode", "u8"],
  ["void_reason", "u8"],
  ["contest_stage", "u8"],
  ["origin", "u8"],
  ["met_late", "bool"],
  ["creator_share_settled", "bool"],
  ["fee_collected", "bool"],
  ["prize_settled", "bool"],
  ["id", "u64"],
  ["creator", "pubkey"],
  ["rent_payer", "pubkey"],
  ["template_version", "u16"],
  ["creator_share_bps", "u16"],
  ["fee_bps", "u16"],
  ["one_sided_fee_bps", "u16"],
  ["feed_id", { bytes: 32 }],
  ["metric_account", "pubkey"],
  ["target", "i128"],
  ["price_exponent", "i32"],
  ["max_age", "u32"],
  ["opens_at", "i64"],
  ["entries_close_at", "i64"],
  ["deadline_at", "i64"],
  ["opening_usd", "u64"],
  ["opening_paid_lamports", "u64"],
  ["opening_price", "i64"],
  ["opening_price_exponent", "i32"],
  ["opening_price_publish_time", "i64"],
  ["prize_lamports", "u64"],
  ["opening_fee_lamports", "u64"],
  ["pool_yes", "u64"],
  ["pool_no", "u64"],
  ["first_baker", "pubkey"],
  ["entries_open", "u32"],
  ["event_seq", "u64"],
  ["observed_value", "i128"],
  ["resolved_at", "i64"],
  ["review_ends_at", "i64"],
  ["contest_ends_at", "i64"],
  ["void_note_hash", { bytes: 32 }],
  ["winning_total", "u64"],
  ["losing_total", "u64"],
  ["distributable", "u64"],
  ["fee_total", "u64"],
  ["creator_share", "u64"],
  ["creator_share_from_fee", "u64"],
  ["paid_out_total", "u64"],
  ["epoch", "u64"],
  ["min_entry_lamports", "u64"],
  ["publish_time", "i64"],
  ["late_yes", "u64"],
  ["late_no", "u64"],
  ["entries_untallied", "u32"],
  ["one_sided_fees", "u64"],
  ["creator_share_reserved", "u64"],
  ["sealed_fees_open", "u32"],
  ...CAMPAIGN_V5,
];

export const ENTRY: Layout = [
  ["tag", "u8"],
  ["version", "u8"],
  ["bump", "u8"],
  ["is_first", "bool"],
  ["campaign", "pubkey"],
  ["baker", "pubkey"],
  ["amount_yes", "u64"],
  ["amount_no", "u64"],
  ["join_count", "u32"],
  ["joins_tallied", "u32"],
  ["late_yes", "u64"],
  ["late_no", "u64"],
  ...ENTRY_V5,
];

export const JOIN: Layout = [
  ["tag", "u8"],
  ["version", "u8"],
  ["bump", "u8"],
  ["side", "u8"],
  ["campaign", "pubkey"],
  ["baker", "pubkey"],
  ["index", "u32"],
  ["joined_at", "i64"],
  ["amount", "u64"],
  ...JOIN_V5,
];

// --- Instruction arguments (after the one-byte discriminator) ---------------------------------

export const SET_TEAM_ARGS: Layout = [
  ["team_len", "u8"],
  ["team", { pubkeys: 5 }],
];
export const TEAM_VOID_CAMPAIGN_ARGS: Layout = [
  ["reason", "u8"],
  ["note_hash", { bytes: 32 }],
];
export const SET_FEE_RECIPIENT_ARGS: Layout = [["fee_recipient", "pubkey"]];
export const TRANSFER_ADMIN_ARGS: Layout = [["new_admin", "pubkey"]];
export const OPEN_CAMPAIGN_ARGS: Layout = [
  ["id", "u64"],
  ["tier", "u8"],
  ["kind", "u8"],
  ["direction", "u8"],
  ["feed_id", { bytes: 32 }],
  ["target", "i128"],
  ["deadline_at", "i64"],
  ["max_lamports", "u64"],
  ["epoch", "u64"],
  ["expected_params_version", "u32"],
  // Sprint 29 (V1): the currency, the co-creator and its split, appended.
  ["currency", "u8"],
  ["co_creator", "pubkey"],
  ["co_creator_share_bps", "u16"],
];
export const JOIN_CAMPAIGN_ARGS: Layout = [
  ["side", "u8"],
  ["amount", "u64"],
  ["min_return_bps", "u32"],
  ["expected_entry_total", "u64"],
  // Sprint 28: the signed Turbo bound, appended.
  ["max_turbo_lamports", "u64"],
];
