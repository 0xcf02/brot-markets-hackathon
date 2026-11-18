/**
 * Purpose: the config the LiteSVM tests start from, in the kit's snake_case: the creation parameters and the v2
 *          sections as the deployment initializes them in Sprint 23 (tests/config_support/mod.rs mirrors them for the
 *          host and Mollusk tests), and the one-tier tables the opening tests set.
 * Version: 0.0.2 (Sprint 24: section 3.2's three tiers)
 * Sprint:  23 (v5 foundations; `DEFAULT_PARAMS` moved here from ./flows.ts); 24
 *
 * The tier table holds section 3.2's three tiers (Loaf US$500, 85%, 1%; Batch US$2,500, 80%, 1.2%; Bakery US$10,000,
 * 75%, 1.5%), which an opening pays exactly from Sprint 24; the sealed entry keeps its own floor and split. The
 * schedule, the limits and the switches are V5-PROGRAM-SPEC section 3.2's defaults; every opening reads the schedule
 * and `kinds_enabled`.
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
  min_entry_usd: 1n, // V5-PROGRAM-SPEC 3.2 and 5.11: US$1, converted at every opening
  sealed_floor_usd: 500n, // V5-PROGRAM-SPEC 3.2 ("as today"): the sealed entry's own floor
  sealed_prize_bps: 9_000, // V5-PROGRAM-SPEC 3.2 ("as today"): the sealed entry's own split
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

/** The three tiers of V5-PROGRAM-SPEC section 3.2, as both initialization files set them from Sprint 24. */
export const LOAF = tier(500n, 8_500, 100);
export const BATCH = tier(2_500n, 8_000, 120);
export const BAKERY = tier(10_000n, 7_500, 150);
export const DEFAULT_TIERS = { count: 3, tiers: [LOAF, BATCH, BAKERY, EMPTY_TIER] };

/** V5-PROGRAM-SPEC section 3.2's schedule; since 2026-11-17 the review bounds are 43,200 s each (section 5.4: 12 hours). */
export const DEFAULT_SCHEDULE = {
  min_duration_secs: 900,
  max_duration_secs: 0,
  entry_close_bps: 500,
  entry_close_floor_secs: 86_400,
  entry_close_short_bps: 2_500,
  entry_close_cap_secs: 604_800,
  review_multiplier: 6,
  review_min_secs: 43_200,
  review_max_secs: 43_200,
  contest_stage1_secs: 86_400,
  contest_stage2_secs: 172_800,
  question_deadline_grid_secs: 300,
};

/**
 * The Fornada's limits as the initialization writes them (Sprint 30, spec 1.0.9 section 5.15): a ticket from US$1 to
 * US$100, no rollover cap.
 */
export const DEFAULT_FORNADA_LIMITS = { stake_min_usd: 1, stake_max_usd: 100, rollover_cap_lamports: 0n };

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

/**
 * The six kinds but `StakeAtLeast` (bit 4); the six MVP features on, the three V1 ones off (63, section 6.1). Sprint 29:
 * `BROT_V1_SWITCHES=on` runs the whole suite with USDC (bit 8), CO_CREATOR (bit 9) and, since Sprint 30, FORNADA (bit
 * 10) on too (1,855), so a SOL campaign is shown to behave the same whatever the V1 switches say.
 */
export const DEFAULT_SWITCHES = {
  kinds_enabled: 0b10_1111,
  features_enabled: process.env.BROT_V1_SWITCHES === "on" ? 63 | 256 | 512 | 1_024 : 63,
};
/** The switches the deploy files carry: the V1 ones always off, whatever `BROT_V1_SWITCHES` says. */
export const BASE_SWITCHES = { ...DEFAULT_SWITCHES, features_enabled: 63 };
