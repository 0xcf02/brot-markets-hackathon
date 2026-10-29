/**
 * Purpose: the test kit's layouts of the scaffold's accounts (V5-PROGRAM-SPEC sections 3.3 to 3.5): the v5 fields of
 *          `Campaign`, `Entry` and `Join`, which ./structs.ts appends to the v1 ones, and the six new accounts, field
 *          by field in the order of the Rust structs. tests/brot/idl.test.ts compares them with the IDL.
 * Version: 0.0.2 (Sprint 26: the campaign's `sponsor_brot_lamports` and `sponsor_brot_returned`)
 * Sprint:  23 (the scaffold after gate G0); 26
 */
import type { Layout } from "./layouts";

/** `Campaign`'s v5 and V1 fields after `sealed_fees_open`, and the reserve that ends it (1,024 bytes in all). */
export const CAMPAIGN_V5: Layout = [
  ["tier", "u8"],
  ["currency", "u8"],
  ["review_window_secs", "u32"],
  ["contest_stage1_secs", "u32"],
  ["contest_stage2_secs", "u32"],
  ["turbo_surcharge_bps", "u16"],
  ["turbo_fee_bps", "u16"],
  ["sponsor_prize_bps", "u16"],
  ["question", "pubkey"],
  ["sponsor_prize_lamports", "u64"],
  ["sponsor_prize_returned", "u64"],
  ["sponsors_count", "u8"],
  ["sponsors_open", "u8"],
  ["seeder_yes", "u64"],
  ["seeder_no", "u64"],
  ["seeder_until", "i64"],
  ["turbo_yes", "u64"],
  ["turbo_no", "u64"],
  ["late_turbo_yes", "u64"],
  ["late_turbo_no", "u64"],
  ["turbo_fee", "u64"],
  ["turbo_distributable", "u64"],
  ["turbo_paid_out", "u64"],
  ["voucher_yes", "u64"],
  ["voucher_no", "u64"],
  ["late_voucher_yes", "u64"],
  ["late_voucher_no", "u64"],
  ["voucher_to_fee", "u64"],
  ["credit_used", "bool"],
  ["co_creator", "pubkey"],
  ["co_creator_share_bps", "u16"],
  ["co_creator_share_reserved", "u64"],
  ["co_creator_share_settled", "bool"],
  ["vault_token_bump", "u8"],
  // Sprint 26 (spec 1.0.5): Brot's parts of added prizes, held until close, and those returned on a void.
  ["sponsor_brot_lamports", "u64"],
  ["sponsor_brot_returned", "u64"],
  // Sprint 30: the Fornadas still to record this campaign as a leg; close waits for zero.
  ["fornada_refs", "u16"],
  ["_reserved", { bytes: 259 }],
];

/** `Entry`'s v5 fields after `late_no`, and its reserve (192 bytes in all). */
export const ENTRY_V5: Layout = [
  ["flags", "u8"],
  ["turbo_yes", "u64"],
  ["turbo_no", "u64"],
  ["late_turbo_yes", "u64"],
  ["late_turbo_no", "u64"],
  ["voucher_yes", "u64"],
  ["voucher_no", "u64"],
  ["late_voucher_yes", "u64"],
  ["late_voucher_no", "u64"],
  ["_reserved", { bytes: 19 }],
];

/** `Join`'s v5 fields after `amount`, and its reserve (160 bytes in all). */
export const JOIN_V5: Layout = [
  ["flags", "u8"],
  ["turbo_amount", "u64"],
  ["usd_micros", "u64"],
  ["price_publish_time", "i64"],
  ["_reserved", { bytes: 47 }],
];

const HEADER: Layout = [
  ["tag", "u8"],
  ["version", "u8"],
  ["bump", "u8"],
];

export const OPENING_CREDITS: Layout = [
  ...HEADER,
  ["creator", "pubkey"],
  ["loaf", "u16"],
  ["batch", "u16"],
  ["bakery", "u16"],
  ["level", "u8"],
  ["expires_at", "i64"],
  ["revision", "u32"],
  ["set_by", "pubkey"],
  ["updated_at", "i64"],
  ["rent_payer", "pubkey"],
  ["_reserved", { bytes: 2 }],
];

export const QUESTION_MARKER: Layout = [
  ...HEADER,
  ["campaign", "pubkey"],
  ["key_hash", { bytes: 32 }],
  ["_reserved", { bytes: 13 }],
];

export const PRIZE_SPONSOR: Layout = [
  ...HEADER,
  ["campaign", "pubkey"],
  ["sponsor", "pubkey"],
  ["usd", "u64"],
  ["prize_lamports", "u64"],
  ["brot_lamports", "u64"],
  ["added_at", "i64"],
  ["settled", "bool"],
  ["_reserved", { bytes: 28 }],
];

export const VOUCHER: Layout = [
  ...HEADER,
  ["baker", "pubkey"],
  ["lamports", "u64"],
  ["expires_at", "i64"],
  ["loaded_by", "pubkey"],
  ["nonce", "u64"],
  // Sprint 29: the voucher's currency, from the reserve.
  ["currency", "u8"],
  ["_reserved", { bytes: 4 }],
];

/** V1 (Sprint 30, spec 1.0.9 section 5.15): a Fornada, in the field order of state/fornada.rs. */
export const FORNADA: Layout = [
  ...HEADER,
  ["vault_bump", "u8"],
  ["status", "u8"],
  ["outcome", "u8"],
  ["leg_count", "u8"],
  ["legs_recorded", "u8"],
  ["legs_void", "u8"],
  ["legs_yes", "u8"],
  ["fee_bps", "u16"],
  ["house_share_bps", "u16"],
  ["id", "u64"],
  ["series", "u64"],
  ["legs", { array: "u64", len: 5 }],
  ["rent_payer", "pubkey"],
  ["created_at", "i64"],
  ["ticket_close_at", "i64"],
  ["stake_min_usd", "u32"],
  ["stake_max_usd", "u32"],
  ["min_stake", "u64"],
  ["max_stake", "u64"],
  ["combo_stake", { array: "u64", len: 32 }],
  ["stakes_total", "u64"],
  ["tickets", "u32"],
  ["tickets_open", "u32"],
  ["rollover_in", "u64"],
  ["fee", "u64"],
  ["house_share", "u64"],
  ["payout_pool", "u64"],
  ["payout_base", "u64"],
  ["rollover_out", "u64"],
  ["paid_out", "u64"],
  ["settled_at", "i64"],
  ["event_seq", "u64"],
  // The review round [FD 2026-10-29]: the rollover cap, fixed at creation.
  ["rollover_cap", "u64"],
  ["_reserved", { bytes: 18 }],
];
/** A ticket (state/fornada/ticket.rs). */
export const TICKET: Layout = [
  ...HEADER,
  ["combo", "u8"],
  ["picks", { bytes: 5 }],
  ["index", "u32"],
  ["fornada", "pubkey"],
  ["baker", "pubkey"],
  ["stake", "u64"],
  ["bought_at", "i64"],
  ["_reserved", { bytes: 35 }],
];
