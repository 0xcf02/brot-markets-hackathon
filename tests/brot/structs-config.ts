/**
 * Purpose: the v2 config's layouts (Sprint 23, V5-PROGRAM-SPEC section 3.2): the creation parameters, the five other
 *          sections, the 1,024-byte `GlobalConfig` and the initialization's arguments, each in the field order of its
 *          Rust struct (state/config.rs and state/config/*.rs). The independent oracle tests/brot/idl.test.ts holds
 *          to the IDL.
 * Version: 0.0.3 (Sprint 30: the Fornada's limits, in the config, its event and `admin_set_limits`'s arguments; 0.0.2,
 *          the scaffold's review: V1's `usdc_mint` and `fee_vault_token_bump`, in the config and its event)
 * Sprint:  23 (v5 foundations; the creation parameters and the config moved here from ./structs.ts); 30
 */
import type { Layout } from "./layouts";

export const CREATION_PARAMS: Layout = [
  ["fee_bps", "u16"],
  ["one_sided_fee_bps", "u16"],
  ["max_open_campaigns", "u32"],
  ["min_entry_lamports", "u64"],
  ["sol_usd_feed_id", { bytes: 32 }],
  ["max_price_age", "u32"],
  ["max_price_conf_bps", "u16"],
  ["campaign_max_age", "u32"],
  ["entry_price_max_age", "u32"],
  ["min_entry_usd", "u64"],
  ["sealed_floor_usd", "u64"],
  ["sealed_prize_bps", "u16"],
];

export const TIER_PARAMS: Layout = [
  ["price_usd", "u64"],
  ["prize_bps", "u16"],
  ["creator_share_bps", "u16"],
];

export const TIER_TABLE: Layout = [
  ["count", "u8"],
  ["tiers", { array: { struct: TIER_PARAMS }, len: 4 }],
];

export const SCHEDULE_PARAMS: Layout = [
  ["min_duration_secs", "u32"],
  ["max_duration_secs", "u32"],
  ["entry_close_bps", "u16"],
  ["entry_close_floor_secs", "u32"],
  ["entry_close_short_bps", "u16"],
  ["entry_close_cap_secs", "u32"],
  ["review_multiplier", "u16"],
  ["review_min_secs", "u32"],
  ["review_max_secs", "u32"],
  ["contest_stage1_secs", "u32"],
  ["contest_stage2_secs", "u32"],
  ["question_deadline_grid_secs", "u32"],
];

export const LIMIT_PARAMS: Layout = [
  ["sponsor_min_usd", "u64"],
  ["sponsor_max_usd", "u64"],
  ["max_sponsors", "u8"],
  ["seeder_min_usd", "u64"],
  ["seeder_max_usd", "u64"],
  ["seeder_window_bps", "u16"],
  ["turbo_surcharge_bps", "u16"],
  ["turbo_fee_bps", "u16"],
  ["voucher_validity_secs", "u32"],
  ["house_share_bps", "u16"],
  ["house_kinds", "u32"],
  ["credits_max", { array: "u16", len: 4 }],
];

/** Sprint 30: the Fornada's limits (state/config/fornada_limits.rs), part of the Limits section. */
export const FORNADA_LIMITS: Layout = [
  ["stake_min_usd", "u32"],
  ["stake_max_usd", "u32"],
  ["rollover_cap_lamports", "u64"],
];

/** `admin_set_limits`'s arguments since Sprint 30: the limits, then the Fornada's. */
export const SET_LIMITS_ARGS: Layout = [
  ["limits", { struct: LIMIT_PARAMS }],
  ["fornada", { struct: FORNADA_LIMITS }],
];

export const ROLE_KEYS: Layout = [
  ["credits_authority", "pubkey"],
  ["house_opener", "pubkey"],
  ["voucher_authority", "pubkey"],
];

export const SWITCHES: Layout = [
  ["kinds_enabled", "u32"],
  ["features_enabled", "u32"],
];

export const KIND_PARAMS: Layout = [["slots", { array: "u64", len: 8 }]];

export const GLOBAL_CONFIG: Layout = [
  ["tag", "u8"],
  ["version", "u8"],
  ["bump", "u8"],
  ["fee_vault_bump", "u8"],
  ["operating_level", "u8"],
  ["team_len", "u8"],
  ["admin", "pubkey"],
  ["pending_admin", "pubkey"],
  ["team", { pubkeys: 5 }],
  ["fee_recipient", "pubkey"],
  ["params", { struct: CREATION_PARAMS }],
  ["open_campaigns", "u32"],
  ["params_version", "u32"],
  ["tiers", { struct: TIER_TABLE }],
  ["schedule", { struct: SCHEDULE_PARAMS }],
  ["limits", { struct: LIMIT_PARAMS }],
  ["roles", { struct: ROLE_KEYS }],
  ["switches", { struct: SWITCHES }],
  ["kind_params", { struct: KIND_PARAMS }],
  ["usdc_mint", "pubkey"],
  ["fee_vault_token_bump", "u8"],
  ["fornada", { struct: FORNADA_LIMITS }],
  ["_reserved", { bytes: 309 }],
];

export const INITIALIZE_CONFIG_ARGS: Layout = [
  ["admin", "pubkey"],
  ["fee_recipient", "pubkey"],
  ["params", { struct: CREATION_PARAMS }],
  ["tiers", { struct: TIER_TABLE }],
  ["schedule", { struct: SCHEDULE_PARAMS }],
  ["limits", { struct: LIMIT_PARAMS }],
  ["switches", { struct: SWITCHES }],
];

/** `ConfigInitialized`'s payload: the initialization's sections (the roles and the kind parameters start at zero). */
export const CONFIG_INITIALIZED: Layout = [
  ["signer", "pubkey"],
  ["admin", "pubkey"],
  ["fee_recipient", "pubkey"],
  ["params", { struct: CREATION_PARAMS }],
  ["tiers", { struct: TIER_TABLE }],
  ["schedule", { struct: SCHEDULE_PARAMS }],
  ["limits", { struct: LIMIT_PARAMS }],
  ["switches", { struct: SWITCHES }],
];

/** `ConfigChanged`'s payload: the section changed, then everything an admin instruction can change. */
export const CONFIG_CHANGED: Layout = [
  ["change", "u8"],
  ["signer", "pubkey"],
  ["admin", "pubkey"],
  ["pending_admin", "pubkey"],
  ["fee_recipient", "pubkey"],
  ["team_len", "u8"],
  ["team", { pubkeys: 5 }],
  ["params", { struct: CREATION_PARAMS }],
  ["tiers", { struct: TIER_TABLE }],
  ["schedule", { struct: SCHEDULE_PARAMS }],
  ["limits", { struct: LIMIT_PARAMS }],
  ["roles", { struct: ROLE_KEYS }],
  ["switches", { struct: SWITCHES }],
  ["kind_params", { struct: KIND_PARAMS }],
  ["usdc_mint", "pubkey"],
  ["fee_vault_token_bump", "u8"],
  ["fornada", { struct: FORNADA_LIMITS }],
];
