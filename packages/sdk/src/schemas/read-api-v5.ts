/**
 * Purpose: the v5 fields of a campaign as the read API serves it (V5-PROGRAM-SPEC 1.0 §3.3, §5.1 to §5.8, §9.5;
 *          Sprint 31), added to `PublicCampaignSchema` (read-api.ts), never replacing a field: how it was opened
 *          (origin, tier, currency, a Levain credit), where its team label comes from, its minimum entry, its schedule
 *          (the review window and contest stages copied at opening, the seeder window), its added prizes (the
 *          third-party count, the pot parts and Brot's parts and what was returned of each, each `PrizeSponsor` still
 *          open), its seeder totals, its Turbo pool (the rates copied at opening, both sides, the late parts, finalize's
 *          snapshot, what was paid out) and its voucher principal. Every amount is the campaign account's own field,
 *          read with the snapshot; nothing is asked of a visitor, and no route takes a wallet.
 * Version: 0.0.2 (Sprint 33: Brot's parts of the added prizes and what was returned of them)
 * Sprint:  31 (the API DTOs); 33
 */
import { z } from "zod";

const Count = z.string().regex(/^\d+$/, "a whole number as a decimal string");
const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");
const Bps = z.number().int().min(0).max(10_000);
const Secs = z.number().int().min(0);

export const CampaignScheduleSchema = z.object({
  opens_at: Count,
  entries_close_at: Count,
  deadline_at: Count,
  review_window_secs: Secs,
  contest_stage1_secs: Secs,
  contest_stage2_secs: Secs,
  /** The end of the seeder window, the first half of the entry window (§5.6). */
  seeder_until: Count,
});

export const CampaignSponsorSchema = z.object({
  sponsor: Address,
  /** The creator's own prize (§5.5): not a sponsorship, outside the range and the three places. */
  is_creator: z.boolean(),
  usd: Count,
  /** The pot part; Brot's part is `brot_lamports`, both in the vault, Brot's held until close (spec 1.0.5). */
  prize_lamports: Count,
  brot_lamports: Count,
  added_at: Count,
  settled: z.boolean(),
});

export const CampaignSponsorsSchema = z.object({
  /** Third-party prizes added (the creator's own is not counted, §5.5). */
  count: z.number().int().min(0),
  /** `PrizeSponsor` accounts not settled yet, the creator's included: the close waits for zero. */
  open: z.number().int().min(0),
  /** The pot part of an added prize, the tier's prize split copied at opening. */
  prize_bps: Bps,
  prize_lamports: Count,
  /** The pot parts returned to their sponsors (a void, a cancel, a one-sided pot, a pot with no entry). */
  returned_lamports: Count,
  /** Brot's parts of the added prizes, held in the vault until close (spec 1.0.5 §5.5; Sprint 33). */
  brot_lamports: Count,
  /** Brot's parts returned to their sponsors: only a void or a house campaign's cancel returns one (Sprint 33). */
  brot_returned_lamports: Count,
  /** The `PrizeSponsor` accounts still on-chain (each closes at its settlement). */
  items: z.array(CampaignSponsorSchema),
});

export const CampaignTurboSchema = z.object({
  surcharge_bps: Bps,
  fee_bps: Bps,
  yes: Count,
  no: Count,
  late_yes: Count,
  late_no: Count,
  /** Set at finalize: Brot's part of the losing side's on-time Turbo, and what the winners share. */
  fee: Count,
  distributable: Count,
  paid_out: Count,
});

export const CampaignV5Fields = {
  origin: z.enum(["Paid", "Credit", "House", "unknown"]),
  tier: z.enum(["None", "Loaf", "Batch", "Bakery", "unknown"]),
  currency: z.enum(["Sol", "Usdc", "unknown"]),
  credit_used: z.boolean(),
  /**
   * Where `creator_is_team` comes from: the indexer's team at the opening; while it has none, the origin or the config's
   * team now (`current_team`, added in the fix round); with no config read, the origin alone.
   */
  creator_is_team_from: z.enum(["indexer", "origin", "current_team"]),
  min_entry_lamports: Count,
  schedule: CampaignScheduleSchema,
  sponsors: CampaignSponsorsSchema,
  seeders: z.object({ yes: Count, no: Count }),
  turbo: CampaignTurboSchema,
  vouchers: z.object({ yes: Count, no: Count, late_yes: Count, late_no: Count, to_fee: Count }),
};

export type CampaignSponsorDto = z.infer<typeof CampaignSponsorSchema>;
