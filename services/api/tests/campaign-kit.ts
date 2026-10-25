/**
 * Purpose: a whole campaign account for the read API's no-cluster tests (Sprint 31): every field of the v2 `Campaign`
 *          as the SDK's decoder reads zero bytes, so a test's partial campaign carries the v5 fields the DTO reads
 *          (dto-v5.ts) at zero, as a new account holds them, and overrides only what it names.
 * Version: 0.0.1
 * Sprint:  31 (the API DTOs)
 */
import { ACCOUNT_LEN, getCampaignDecoder, type Campaign } from "@brot/sdk/read";

/** Every field of a campaign account at zero. */
export const ZERO_CAMPAIGN: Campaign = getCampaignDecoder().decode(new Uint8Array(ACCOUNT_LEN.campaign));
