/**
 * Purpose: the indexer's closed-campaigns route as a zod schema (2026-11-12): a campaign whose account
 *          `close_campaign` deleted, as the indexer's events still hold it, so the home page's "Paid" and "Voided"
 *          chips and a closed campaign's page can show it. One item is one (address, opening) pair, never one id: a
 *          closed campaign's address can carry a new campaign later. Amounts are lamports or, for a USDC campaign
 *          (`currency`), token units; times are Unix seconds. `GET /api/v1/closed-campaigns?campaign=&opening=&limit=&offset=`
 *          on the indexer, forwarded unchanged by the read API; newest close first. It only adds to TP §6. The
 *          conventions are indexer.ts's.
 * Version: 0.0.5 (Sprint 49: `cake`, kind 19's names; 0.0.4, Sprint 48's fix round: `house_demo` nullable; 0.0.3, Sprint 48: `house_demo`; 0.0.2, 2026-11-13: `settle_mode`, so a refund is never shown as paid out)
 * Sprint:  08 (indexer, API, relay and points), the closed campaigns' history; 48; 49
 */
import { z } from "zod";

import { CakeItemSchema } from "./indexer-cake";

const Count = z.string().regex(/^\d+$/, "a whole number as a decimal string");
const Signed = z.string().regex(/^-?\d+$/, "an integer as a decimal string");
const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");
const Hex32 = z.string().regex(/^[0-9a-f]{64}$/, "32 bytes in hex");
const Bps = z.number().int().min(0).max(10_000);

export const ClosedCampaignSchema = z.object({
  campaign: Address,
  opening: z.number().int().min(1),
  id: Count,
  /** "paid" for a YES or NO, "void" for a void or a cancel: the read API's public states of a settled campaign. */
  state: z.enum(["paid", "void"]),
  /** What writes its sentence (kind, direction, the feed, the target and the target feed's exponent, the account). */
  kind: z.string(),
  direction: z.string(),
  feed_id: Hex32,
  metric_account: Address,
  target: Signed,
  price_exponent: z.number().int(),
  /** "Sol" or "Usdc": what every amount below is counted in (lamports or token units). */
  currency: z.string(),
  origin: z.string(),
  creator: Address,
  creator_is_team: z.boolean(),
  outcome: z.enum(["Yes", "No", "Void"]),
  /** The program's `VoidReason` name for a void, null otherwise. */
  void_reason: z.string().nullable(),
  /**
   * How the program settled it (`CampaignFinalized`): "Split" pays the winners from the losing side; "OneSided"
   * refunds every entry (one side only, or a losing side too small for the fees); "Refund" is a void's, or a YES or NO
   * nobody entered. Null when the indexer has none; absent from an indexer older than 2026-11-13.
   */
  settle_mode: z.enum(["Split", "OneSided", "Refund"]).nullable().optional(),
  /** A creator's cancel before the first entry. */
  cancelled: z.boolean(),
  /**
   * Sprint 48 (lane qs): a kind 19 opening whose Cake is a house demonstration (QUESTION-FORMATS-SPEC section 7.9);
   * false on every other kind; null when the indexer cannot tell (its `CakeCreated` not placed). Absent from an
   * indexer older than Sprint 48.
   */
  house_demo: z.boolean().nullable().optional().catch(null),
  /**
   * Sprint 49 (lane qs): what names a kind 19 opening's answers (./indexer-cake.ts `CakeItemSchema`); null on every
   * other kind, when the indexer cannot tell, and for a `cake` this schema does not know (one odd item never fails
   * its page). Absent from an indexer older than Sprint 49.
   */
  cake: CakeItemSchema,
  pool_yes: Count,
  pool_no: Count,
  prize_lamports: Count,
  sponsor_prize_lamports: Count,
  /** Wallets that entered (one `Entry` account each), the creator's own included, as the live list counts. */
  entries_count: z.number().int().min(0),
  /** Everything the settlements paid to wallets (bakers, creator, co-creator, opener, sponsors), and the bakers' part. */
  paid_total: Count,
  paid_bakers: Count,
  fee_bps: Bps,
  one_sided_fee_bps: Bps,
  creator_share_bps: Bps,
  opens_at: Count,
  entries_close_at: Count,
  deadline_at: Count,
  review_ends_at: Count.nullable(),
  /** The block time of `CampaignClosed`, null when the node gave none; `closed_slot` orders the list. */
  closed_at: Count.nullable(),
  closed_slot: Count,
});

export const ClosedCampaignsSchema = z.object({
  as_of_slot: Count,
  chain_time: Count.nullable(),
  total: z.number().int().min(0),
  offset: z.number().int().min(0),
  limit: z.number().int().min(1).max(100),
  items: z.array(ClosedCampaignSchema),
});

export type ClosedCampaign = z.infer<typeof ClosedCampaignSchema>;
export type ClosedCampaigns = z.infer<typeof ClosedCampaignsSchema>;
