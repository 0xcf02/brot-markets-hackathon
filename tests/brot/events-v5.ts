/**
 * Purpose: the kit's layouts of the scaffold's events 23 to 30 (V5-PROGRAM-SPEC sections 6 and 6.1), in the field
 *          order of programs/brot-markets/src/events/{credits,sponsor,voucher}.rs, and the v5 tail the changed
 *          `EntryAdded` shares with `VoucherUsed`. ./events.ts adds them to `EVENTS`.
 * Version: 0.0.2 (the scaffold's review: the final `CampaignOpened`)
 * Sprint:  23 (the scaffold after gate G0)
 */
import type { Layout } from "./layouts";

/** `EntryAdded`'s fields, the v5 ones last (flags, Turbo, USD value and its price's publish time). */
export const ENTRY_ADDED: Layout = [
  ["campaign", "pubkey"],
  ["seq", "u64"],
  ["baker", "pubkey"],
  ["side", "u8"],
  ["is_first", "bool"],
  ["amount", "u64"],
  ["pool_yes", "u64"],
  ["pool_no", "u64"],
  ["entry_yes", "u64"],
  ["entry_no", "u64"],
  ["flags", "u8"],
  ["turbo_amount", "u64"],
  ["usd_micros", "u64"],
  ["price_publish_time", "i64"],
];

/**
 * `CampaignOpened`'s fields: v1's, then the v5 ones the campaign stores at opening (the tier to the question), the
 * question key and every other opening-time field (the scaffold's review: the indexer's codec is final).
 */
export const CAMPAIGN_OPENED: Layout = [
  ["campaign", "pubkey"],
  ["seq", "u64"],
  ["id", "u64"],
  ["creator", "pubkey"],
  ["origin", "u8"],
  ["kind", "u8"],
  ["direction", "u8"],
  ["feed_id", { bytes: 32 }],
  ["metric_account", "pubkey"],
  ["target", "i128"],
  ["price_exponent", "i32"],
  ["max_age", "u32"],
  ["template_version", "u16"],
  ["opens_at", "i64"],
  ["entries_close_at", "i64"],
  ["deadline_at", "i64"],
  ["fee_bps", "u16"],
  ["one_sided_fee_bps", "u16"],
  ["creator_share_bps", "u16"],
  ["opening_usd", "u64"],
  ["opening_paid_lamports", "u64"],
  ["opening_price", "i64"],
  ["opening_price_exponent", "i32"],
  ["opening_price_publish_time", "i64"],
  ["prize_lamports", "u64"],
  ["opening_fee_lamports", "u64"],
  ["epoch", "u64"],
  ["tier", "u8"],
  ["currency", "u8"],
  ["review_window_secs", "u32"],
  ["question", "pubkey"],
  ["question_key", { bytes: 32 }],
  ["contest_stage1_secs", "u32"],
  ["contest_stage2_secs", "u32"],
  ["turbo_surcharge_bps", "u16"],
  ["turbo_fee_bps", "u16"],
  ["sponsor_prize_bps", "u16"],
  ["seeder_until", "i64"],
  ["credit_used", "bool"],
  ["co_creator", "pubkey"],
  ["co_creator_share_bps", "u16"],
  ["co_creator_share_reserved", "u64"],
];

export const EVENTS_V5: Record<string, { discriminator: number; layout: Layout }> = {
  CreditsSet: {
    discriminator: 23,
    layout: [
      ["signer", "pubkey"],
      ["creator", "pubkey"],
      ["loaf", "u16"],
      ["batch", "u16"],
      ["bakery", "u16"],
      ["level", "u8"],
      ["expires_at", "i64"],
      ["revision", "u32"],
      ["rent_payer", "pubkey"],
    ],
  },
  CreditsClosed: {
    discriminator: 24,
    layout: [
      ["signer", "pubkey"],
      ["creator", "pubkey"],
      ["rent_payer", "pubkey"],
      ["rent_returned", "u64"],
    ],
  },
  CampaignCancelled: {
    discriminator: 25,
    layout: [
      ["campaign", "pubkey"],
      ["seq", "u64"],
      ["signer", "pubkey"],
      ["origin", "u8"],
      ["credit_burned", "bool"],
      ["valve_released", "bool"],
    ],
  },
  SponsorPrizeAdded: {
    discriminator: 26,
    layout: [
      ["campaign", "pubkey"],
      ["seq", "u64"],
      ["sponsor", "pubkey"],
      ["is_creator", "bool"],
      ["usd", "u64"],
      ["paid", "u64"],
      ["prize_lamports", "u64"],
      ["brot_lamports", "u64"],
      ["price", "i64"],
      ["exponent", "i32"],
      ["publish_time", "i64"],
      ["sponsor_prize_lamports", "u64"],
      ["sponsors_count", "u8"],
    ],
  },
  SponsorPrizeSettled: {
    discriminator: 27,
    layout: [
      ["campaign", "pubkey"],
      ["seq", "u64"],
      ["sponsor", "pubkey"],
      ["prize_returned", "u64"],
      ["rent_returned", "u64"],
    ],
  },
  VoucherLoaded: {
    discriminator: 28,
    layout: [
      ["loaded_by", "pubkey"],
      ["baker", "pubkey"],
      ["voucher", "pubkey"],
      ["lamports", "u64"],
      ["nonce", "u64"],
      ["expires_at", "i64"],
    ],
  },
  VoucherUsed: { discriminator: 29, layout: [...ENTRY_ADDED, ["voucher", "pubkey"], ["nonce", "u64"]] },
  VoucherReclaimed: {
    discriminator: 30,
    layout: [
      ["voucher", "pubkey"],
      ["baker", "pubkey"],
      ["loaded_by", "pubkey"],
      ["lamports", "u64"],
      ["nonce", "u64"],
      ["rent_returned", "u64"],
    ],
  },
};
