/**
 * Purpose: the program's account sizes, type tags and layout versions (`ACCOUNT_LEN`, `ACCOUNT_TAG`, `LAYOUT_VERSION`):
 *          the v2 types', the scaffold's (./constants-v5.ts) and Sprint 43's `PoolWindow` (./constants-pool.ts), merged.
 *          Moved out of ./constants.ts, which re-exports them; tests/sdk/contract-accounts.test.ts compares them with
 *          state/mod.rs and each type's `zero_copy!`.
 * Version: 0.0.2 (Sprint 44: the question expansion's five, ./constants-questions.ts; 0.0.1, Sprint 43: moved here with
 *          the pool window's)
 * Sprint:  05 (SDK); 23 (v5); 43 (the pool-price kind); 44
 */
import { ACCOUNT_LEN_POOL, ACCOUNT_TAG_POOL, LAYOUT_VERSION_POOL } from "./constants-pool";
import { ACCOUNT_LEN_QUESTIONS, ACCOUNT_TAG_QUESTIONS, LAYOUT_VERSION_QUESTIONS } from "./constants-questions";
import { ACCOUNT_LEN_V5, ACCOUNT_TAG_V5, LAYOUT_VERSION_V5 } from "./constants-v5";

/**
 * Account sizes and type tags (state/*.rs; pinned by programs/brot-markets/tests/layout.rs). Sprint 23: the v2
 * sizes of V5-PROGRAM-SPEC section 3.1. `GlobalConfig` and `Campaign` share 1,024 bytes, so a listing filtered by
 * size alone also returns the config: the decoders' tag check (`decodeCampaign`) is what tells them apart.
 */
export const ACCOUNT_LEN = {
  globalConfig: 1_024,
  campaign: 1_024,
  entry: 192,
  join: 160,
  vault: 0,
  feeVault: 0,
  referralLink: 96,
  sealedFee: 112,
  ...ACCOUNT_LEN_V5,
  ...ACCOUNT_LEN_POOL,
  ...ACCOUNT_LEN_QUESTIONS,
} as const;
const ACCOUNT_TAG_V2 = { globalConfig: 1, campaign: 2, entry: 3, join: 5, referralLink: 4, sealedFee: 6 } as const;
export const ACCOUNT_TAG = {
  ...ACCOUNT_TAG_V2,
  ...ACCOUNT_TAG_V5,
  ...ACCOUNT_TAG_POOL,
  ...ACCOUNT_TAG_QUESTIONS,
} as const;
/** The layout version of each type (`state::layout_version`): the four reworked in Sprint 23 at 2, the others at 1. */
export const LAYOUT_VERSION = {
  ...{ globalConfig: 2, campaign: 2, entry: 2, join: 2, referralLink: 1, sealedFee: 1 },
  ...LAYOUT_VERSION_V5,
  ...LAYOUT_VERSION_POOL,
  ...LAYOUT_VERSION_QUESTIONS,
} as const satisfies Record<keyof typeof ACCOUNT_TAG, number>;
