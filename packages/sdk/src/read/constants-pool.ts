/**
 * Purpose: the pool-price kind's numbers a client needs (Sprint 43, `PoolPriceAverage`): Raydium CPMM's program ids,
 *          the seed, size, tag and layout version of Brot's copy of a pool's record (`PoolWindow`), the window's shape,
 *          and the kind-parameter slots it claims with the bounds `admin_set_kind_params` holds them to. Mirrors
 *          programs/brot-markets/src/constants/pool.rs and state/pool_window.rs; tests/sdk/contract-pool.test.ts
 *          compares them. ./constants-accounts.ts merges the account tables into `ACCOUNT_LEN` and its kin.
 * Version: 0.0.1
 * Sprint:  43 (the pool-price kind)
 */
import { address } from "@solana/kit";

/** Raydium CPMM on mainnet, and on devnet (accepted beside it by every build but `mainnet`). */
export const CPMM_PROGRAM_ID = address("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");
export const CPMM_DEVNET_PROGRAM_ID = address("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");

/**
 * The accounts a `PoolPriceAverage` opening passes after its listed ones, read-only, in this order: the pool's record,
 * its token's mint, its vault 0 and its vault 1 (`POOL_OPENING_ACCOUNTS`, open_campaign/v1_opening.rs), before the
 * co-creator and a USDC opening's token tail.
 */
export const POOL_OPENING_ACCOUNTS = 4;

/** `["pool_window", campaign]`: Brot's copy of a pool-price campaign's pool record. */
export const SEEDS_POOL = { poolWindow: "pool_window" } as const;
/** `PoolWindow` (state/pool_window.rs; pinned by programs/brot-markets/tests/layout_v5.rs): 464 bytes, tag 13, v1. */
export const ACCOUNT_LEN_POOL = { poolWindow: 464 } as const;
export const ACCOUNT_TAG_POOL = { poolWindow: 13 } as const;
export const LAYOUT_VERSION_POOL = { poolWindow: 1 } as const;

/**
 * The window after entries close, cut into `subWindows` equal parts (the reading is the median of their averages)
 * between `edges` edges; the 15 s a CPMM record entry may run past its stamp; the ten minutes the pool's record must
 * cover at opening, whose average is "the recent average".
 */
export const POOL_WINDOW_SHAPE = {
  subWindows: 11,
  edges: 12,
  stampSlackSeconds: 15,
  recentSpanSeconds: 600,
  /** `edges_mask` once all twelve edges are recorded (`ALL_EDGES`). */
  allEdges: 0x0fff,
} as const;

/** The kind-parameter slots the pool-price kind claims (`KindParams.slots`), by index. */
export const POOL_KIND_SLOTS = {
  /** The pool's minimum liquidity, both sides, whole US$. */
  minLiquidityUsd: 0,
  /** The target's minimum distance from the recent average and from the spot price, bps. */
  minDistanceBps: 1,
  /** The shortest window after entries close, seconds. */
  minWindowSecs: 2,
  /** The pool's minimum age at opening, from its `open_time`, seconds (no setter bound). */
  minAgeSecs: 3,
  /** The gap cap: the longest stretch without a swap a window tolerates, seconds; copied into `max_age`. */
  gapCapSecs: 4,
} as const;

/**
 * The setter's bounds on those slots (`KindParams::validate`): each slot is 0 (off: the kind does not open) or within
 * them, else `LimitOutOfRange`. `null` is no ceiling (`u64::MAX`).
 */
export const POOL_KIND_BOUNDS = {
  minLiquidityUsd: { min: 1_000n, max: null },
  minDistanceBps: { min: 100n, max: 10_000n },
  minWindowSecs: { min: 21_600n, max: null },
  gapCapSecs: { min: 30n, max: 600n },
} as const;
