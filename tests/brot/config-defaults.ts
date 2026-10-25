/**
 * Purpose: the config the LiteSVM tests start from, in the kit's snake_case: the creation parameters and the v2
 *          sections as the deployment initializes them in Sprint 23 (tests/config_support/mod.rs mirrors them for the
 *          host and Mollusk tests), and the one-tier tables the opening tests set.
 * Version: 0.0.1
 * Sprint:  23 (v5 foundations; `DEFAULT_PARAMS` moved here from ./flows.ts)
 *
 * The tier table holds the Loaf alone at today's price, US$500 with 9,000 and 100 bps [PROP]: until Sprint 24 an
 * opening and a sealed entry read that slot as v1 read `opening_fee_usd`, `opening_prize_bps` and
 * `creator_share_bps`. The schedule, the limits and the switches are V5-PROGRAM-SPEC section 3.2's defaults, stored and
 * read by nothing until their sprints.
 */
import * as P from "./program";

/** The creation parameters of the founder's decisions, with the [AC] devnet values of Sprint 02 and the v2 fields. */
export const DEFAULT_PARAMS = {
  fee_bps: 1_000, // P1 section 3.3
  one_sided_fee_bps: 100, // P1 section 3.5
  max_open_campaigns: 1_000, // [AC] the keeper's design load (X1.8)
  min_entry_lamports: 10_000_000n, // P-5
  sol_usd_feed_id: P.SOL_USD_FEED_ID, // D-f
  max_price_age: 120, // [AC] devnet: at least 90 s (TP section 3.4.1)
  max_price_conf_bps: 50, // [INF] 0.5%, as for price campaigns
  campaign_max_age: 120, // [AC] devnet: at least 90 s; never below 30 s
  entry_price_max_age: 120, // V5-PROGRAM-SPEC 3.2, unused until Sprint 27
  min_entry_usd: 1n, // V5-PROGRAM-SPEC 3.2, unused until Sprint 24
  sealed_floor_usd: 500n, // V5-PROGRAM-SPEC 3.2 ("as today"), unused until Sprint 24
  sealed_prize_bps: 9_000, // V5-PROGRAM-SPEC 3.2 ("as today"), unused until Sprint 24
};

/** One tier, in the kit's terms. */
export const tier = (price_usd: bigint, prize_bps: number, creator_share_bps: number) => ({
  price_usd,
  prize_bps,
  creator_share_bps,
});
const EMPTY_TIER = tier(0n, 0, 0);

/** A table that offers `loaf` alone. */
export const loafOnly = (loaf: ReturnType<typeof tier>) => ({
  count: 1,
  tiers: [loaf, EMPTY_TIER, EMPTY_TIER, EMPTY_TIER],
});

/** Sprint 23's table: the Loaf at today's price (D-b: US$500, 90% prize; D-g: the creator's 1%) [PROP]. */
export const DEFAULT_TIERS = loafOnly(tier(500n, 9_000, 100));

/** V5-PROGRAM-SPEC section 3.2's schedule. */
export const DEFAULT_SCHEDULE = {
  min_duration_secs: 900,
  max_duration_secs: 0,
  entry_close_bps: 500,
  entry_close_floor_secs: 86_400,
  entry_close_short_bps: 2_500,
  entry_close_cap_secs: 604_800,
  review_multiplier: 6,
  review_min_secs: 5_400,
  review_max_secs: 21_600,
  contest_stage1_secs: 86_400,
  contest_stage2_secs: 172_800,
  question_deadline_grid_secs: 300,
};

/** V5-PROGRAM-SPEC section 3.2's limits. */
export const DEFAULT_LIMITS = {
  sponsor_min_usd: 500n,
  sponsor_max_usd: 5_000n,
  max_sponsors: 3,
  seeder_min_usd: 500n,
  seeder_max_usd: 5_000n,
  seeder_window_bps: 5_000,
  turbo_surcharge_bps: 500,
  turbo_fee_bps: 2_000,
  voucher_validity_secs: 5_184_000,
  house_share_bps: 100,
  house_kinds: 0b11_1111,
  // Level 3's package (section 3.2, [G0]): Loaf 15, Batch 10, Bakery 5, the fourth slot 0.
  credits_max: [15, 10, 5, 0],
};

/** The six kinds but `StakeAtLeast` (bit 4); the six MVP features on, the three V1 ones off (63, section 6.1). */
export const DEFAULT_SWITCHES = { kinds_enabled: 0b10_1111, features_enabled: 63 };
