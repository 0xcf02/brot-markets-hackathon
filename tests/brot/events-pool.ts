/**
 * Purpose: the kit's layouts of the pool-price kind's two events, 43 and 44 (Sprint 43), in the field order of
 *          programs/brot-markets/src/events/pool_window.rs. ./events.ts adds them to `EVENTS`, so every LiteSVM test
 *          checks the SDK's decoding of them against these.
 * Version: 0.0.1
 * Sprint:  43 (the pool-price kind)
 */
import type { Layout } from "./layouts";

export const EVENTS_POOL: Record<string, { discriminator: number; layout: Layout }> = {
  /** Each `track_pool_window`, with the campaign's next `seq` and what the window holds after it (53 bytes). */
  PoolWindowTracked: {
    discriminator: 43,
    layout: [
      ["campaign", "pubkey"],
      ["seq", "u64"],
      ["scanned_until", "i64"],
      ["edges_mask", "u16"],
      ["quiet_mask", "u16"],
      ["lost", "u8"],
    ],
  },
  /** `close_pool_window`: no `seq`, since it may follow `CampaignClosed` (104 bytes). */
  PoolWindowClosed: {
    discriminator: 44,
    layout: [
      ["window", "pubkey"],
      ["campaign", "pubkey"],
      ["payer", "pubkey"],
      ["rent_returned", "u64"],
    ],
  },
};
