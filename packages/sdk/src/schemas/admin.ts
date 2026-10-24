/**
 * Purpose: the team's metrics as a zod schema (the admin panel, 2026-10-19): what the indexer's private route
 *          `/internal/v1/admin/metrics` answers and what the site's /admin dashboard reads, on the server only. Volume
 *          (every entry, both sides, late joins included), the reserve (SOL the program holds for campaigns not yet
 *          closed, from the indexer's books), Brot's fees and the creators' shares as they reached their vault or
 *          wallet, the campaigns by kind, status and outcome, and the wallets: active in the last 24 hours and 7 days,
 *          the totals, the 7-day retention and the two rankings; Brot's revenue on the way (the fees not collected
 *          yet: recorded results, and a range for open campaigns); and the series by UTC day, week and month (volume,
 *          entries, active wallets, Brot's fees) for the dashboard's chart. The read API's conventions: amounts as
 *          lamport strings, counts and times as decimal strings (Unix seconds, UTC), addresses base58, with
 *          `as_of_slot` and `chain_time`.
 * Version: 0.3.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 *
 * The rankings carry wallet addresses, which no public route does (the privacy review, TP §8.2): this answer never
 * leaves the server that renders /admin for a signed-in team wallet.
 */
import { z } from "zod";

const Lamports = z.string().regex(/^\d+$/, "lamports as a decimal string");
const Count = z.string().regex(/^\d+$/, "a whole number as a decimal string");
const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");
const Signature = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/, "a base58 signature");
const Opening = z.number().int().min(1);

/** The most rows each ranking carries. */
export const ADMIN_RANKING_SIZE = 10;
/** The buckets of each series, the current (still running) one last: 30 days, 12 weeks from Monday, 12 months. */
export const ADMIN_SERIES_SIZE = { day: 30, week: 12, month: 12 } as const;

const Volume = z.object({
  total: Lamports,
  yes: Lamports,
  no: Lamports,
  entries: Count,
  /** Entries whose block time falls in the last 24 hours or 7 days of `judged_at`. */
  last_24h: Lamports,
  last_7d: Lamports,
  /** Every settlement payout (bakers, creators, openers' refunds): what went back out to wallets. */
  paid_out: Lamports,
});

const Reserve = z.object({
  /** Pots, prizes and opening fees of every campaign not yet closed, less what already left its vault. */
  total: Lamports,
  /** The part of campaigns that still take entries or wait for their result (nothing has left them yet). */
  live: Lamports,
  /** The part of finalized campaigns still paying out. */
  settling: Lamports,
  campaigns: Count,
});

const Fees = z.object({
  brot: z.object({
    /** Every `FeeCollected`: what moved to the fee vault. */
    total: Lamports,
    /** From the losing side and one-sided pots, net of the creator's part. */
    from_pots: Lamports,
    /** The 10% of paid openings, kept (P-4). */
    from_openings: Lamports,
    /** Every `FeesSwept`: what left the fee vault for the fee recipient. */
    swept: Lamports,
    campaigns: Count,
    /** `FeeCollected` whose block time falls in the last 24 hours or 7 days of `judged_at`. */
    last_24h: Lamports,
    last_7d: Lamports,
  }),
  creators: z.object({
    /** Every `CreatorShareSettled` that reached a creator's wallet; a reserved share paid at close is not counted. */
    total: Lamports,
    payouts: Count,
    wallets: Count,
  }),
});

const KindRow = z.object({ kind: z.string(), campaigns: Count, volume: Lamports });
const StatusRow = z.object({ status: z.string(), campaigns: Count });

const TopCampaign = z.object({
  address: Address,
  opening: Opening,
  id: Count,
  kind: z.string(),
  status: z.string(),
  creator_is_team: z.boolean(),
  volume: Lamports,
  pool_yes: Lamports,
  pool_no: Lamports,
  entries: Count,
  bakers: Count,
});

const Campaigns = z.object({
  total: Count,
  by_team: Count,
  by_others: Count,
  by_kind: z.array(KindRow),
  by_status: z.array(StatusRow),
  /** Results as recorded: YES, NO, Void, and none yet. */
  by_outcome: z.object({ yes: Count, no: Count, void: Count, unresolved: Count }),
  /** By their pools now: both sides, one side, no entry. */
  by_sides: z.object({ two_sided: Count, one_sided: Count, empty: Count }),
  /** Entries per side, counted, across every campaign. */
  entries_by_side: z.object({ yes: Count, no: Count }),
  top_by_volume: z.array(TopCampaign).max(ADMIN_RANKING_SIZE),
});

const WalletRow = z.object({ wallet: Address, volume: Lamports, entries: Count, campaigns: Count });
const LargestEntry = z.object({
  wallet: Address,
  amount: Lamports,
  side: z.enum(["yes", "no"]),
  campaign: Address,
  opening: Opening,
  signature: Signature,
  block_time: Count.nullable(),
});

const Wallets = z.object({
  /** Every wallet that entered or opened a campaign. */
  total: Count,
  bakers: Count,
  creators: Count,
  /** Creators that are not a team key. */
  creators_outside_team: Count,
  /** Wallets that entered or opened in the last 24 hours (DAU) and 7 days (WAU) of `judged_at`. */
  active_24h: Count,
  active_7d: Count,
  /** Of the wallets active 14 to 7 days before `judged_at`, those active again in the last 7 days. */
  retention_7d: z.object({ base: Count, returned: Count }),
  top_by_volume: z.array(WalletRow).max(ADMIN_RANKING_SIZE),
  largest_entries: z.array(LargestEntry).max(ADMIN_RANKING_SIZE),
});

const PendingCampaign = z.object({
  address: Address,
  opening: Opening,
  id: Count,
  status: z.string(),
  /** The result is recorded (in review, contested, paying out): `if_yes` and `if_no` are its one figure. */
  recorded: z.boolean(),
  pool_yes: Lamports,
  pool_no: Lamports,
  /** Brot's part if the campaign ended now with a YES, and with a NO. */
  if_yes: Lamports,
  if_no: Lamports,
});

/** What `collect_fee` will still move to the fee vault, from campaigns not closed whose fee is not collected yet. */
const Pending = z.object({
  recorded: Lamports,
  recorded_campaigns: Count,
  /** Open campaigns, if they ended now, without a void: the sum of each one's lesser and greater outcome. */
  open_low: Lamports,
  open_high: Lamports,
  open_campaigns: Count,
  campaigns: z.array(PendingCampaign).max(ADMIN_RANKING_SIZE),
});

/** One UTC day, week (from Monday) or month, from `start`; entries and fees without a block time are left out. */
const Bucket = z.object({ start: Count, volume: Lamports, entries: Count, wallets: Count, revenue: Lamports });

const Series = z.object({
  day: z.array(Bucket).length(ADMIN_SERIES_SIZE.day),
  week: z.array(Bucket).length(ADMIN_SERIES_SIZE.week),
  month: z.array(Bucket).length(ADMIN_SERIES_SIZE.month),
});

export const AdminMetricsSchema = z.object({
  as_of_slot: Count,
  chain_time: Count.nullable(),
  /** The indexer's clock, Unix seconds, that the 24-hour and 7-day windows were judged at. */
  judged_at: Count,
  volume: Volume,
  reserve: Reserve,
  fees: Fees,
  pending: Pending,
  campaigns: Campaigns,
  wallets: Wallets,
  series: Series,
});

export type AdminMetrics = z.infer<typeof AdminMetricsSchema>;
export type AdminBucket = z.infer<typeof Bucket>;
export type AdminPeriod = keyof typeof ADMIN_SERIES_SIZE;
