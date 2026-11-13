/**
 * Purpose: closed-campaign items for the site's tests (2026-11-12), shaped as the indexer's closed-campaigns route
 *          answers (`ClosedCampaign`). The two IslandDAO V5 check-in campaigns are modelled on their public activity
 *          (`/api/v1/campaigns/<address>/activity`, read 2026-11-12): the pools after the last entry, the bakers, what
 *          the settlements paid and the block time of `CampaignClosed` are theirs; the opening and close of entries are
 *          the house rule (25% of the duration before the deadline) applied to their public opening time, which
 *          reproduces the first one's recorded close (15:38:37 UTC on the 11th). The activity does not carry the added
 *          prize, so it is left at zero here, and the result (NO) is read from who was paid. Test data only.
 * Version: 0.1.0
 * Sprint:  10 (site: campaign list); the closed campaigns' history
 */
import type { ClosedCampaign } from "@brot/sdk/schemas";

const TEAM = "CeehYWp5KFXpZyFx8kUarjv4PPPPSPaxiZAPN3qR5tFU";

const checkin: ClosedCampaign = {
  ...{ campaign: "5GVbvMYew6BZMC4URnJRE5QjsbyEECs2694TsyQsanro", opening: 1, id: "12334439866932620845" },
  ...{ state: "paid", kind: "CheckinMirror", direction: "Above", feed_id: "0".repeat(64) },
  ...{ metric_account: "CUA6UU2zbM9ZZeWyF1nR2uMpG6zEPM4XJ3epsvgQKwWB", target: "60", price_exponent: 0 },
  ...{ currency: "Sol", origin: "House", creator: TEAM, creator_is_team: true },
  ...{ outcome: "No", void_reason: null, cancelled: false },
  ...{ pool_yes: "1000000000", pool_no: "500000000", prize_lamports: "0", sponsor_prize_lamports: "0" },
  ...{ entries_count: 2, paid_total: "11238698109", paid_bakers: "11238698109" },
  ...{ fee_bps: 1000, one_sided_fee_bps: 100, creator_share_bps: 100 },
  ...{ opens_at: "1794288867", entries_close_at: "1794411517", deadline_at: "1794452400", review_ends_at: null },
  ...{ closed_at: "1794474266", closed_slot: "521411845" },
};

/** The first IslandDAO final-day campaign (unlisted by the team since 2026-11-10). */
export const ISLAND_FIRST: ClosedCampaign = checkin;

/** The second one, the themed campaign the home page listed. */
export const ISLAND_SECOND: ClosedCampaign = {
  ...checkin,
  ...{ campaign: "73SLjmQ9bggiNoyKbpPL4qBrTdMShKPWzFuGrsxg845L", id: "5368792077394394715" },
  metric_account: "CFBX7LeqXNLzLkVbXERJpeYCEjKJmaLgkC8nS53c4McM",
  ...{ pool_yes: "14100000000", pool_no: "9250000000", entries_count: 12 },
  ...{ paid_total: "32052999895", paid_bakers: "32052999895" },
  ...{ opens_at: "1794320927", entries_close_at: "1794419532", closed_at: "1794474133", closed_slot: "521411295" },
};

/** A price campaign voided by a stale feed: every entry refunded. */
export const PRICE_VOID: ClosedCampaign = {
  ...checkin,
  ...{ campaign: "11111111111111111111111111111112", id: "7", state: "void", kind: "PriceTouch", origin: "Paid" },
  ...{ feed_id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", target: "9000000000000" },
  ...{ metric_account: "APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5", price_exponent: -8, direction: "Above" },
  ...{ creator: "11111111111111111111111111111113", creator_is_team: false, outcome: "Void" },
  ...{ void_reason: "StaleFeed", pool_yes: "2000000000", pool_no: "0", prize_lamports: "4500000000" },
  ...{ entries_count: 1, paid_total: "2000000000", paid_bakers: "2000000000" },
  ...{ opens_at: "1790000000", entries_close_at: "1790400000", deadline_at: "1790500000", closed_at: "1790600000" },
  closed_slot: "400000000",
};

/** A campaign nobody entered, closed after its void: it leaves the home page the way a live one does. */
export const EMPTY_CLOSED: ClosedCampaign = {
  ...PRICE_VOID,
  ...{ campaign: "11111111111111111111111111111114", id: "8", pool_yes: "0", entries_count: 0 },
  ...{ paid_total: "0", paid_bakers: "0", closed_slot: "400000001" },
};
