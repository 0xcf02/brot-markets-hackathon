/**
 * Purpose: the v5 part of a `campaigns` row (V5-PROGRAM-SPEC 1.0 §3.3, §5.4 to §5.10, §6; Sprint 31): the terms the
 *          opening copied (origin, tier, currency, the review window and contest stages, the Turbo and sponsor rates,
 *          the seeder window, the credit, the question), and the totals the opening's events carry, folded in `seq`
 *          order as the program moves its account: each join's Turbo, seeder and voucher amounts by side (a
 *          `VoucherUsed` is a join), the late totals of `LateTallied`, the added prizes (`SponsorPrizeAdded`: the pot
 *          part and Brot's part, the third-party count) and what `SponsorPrizeSettled` returned, split by that
 *          sponsor's add into the pot part (`sponsor_prize_returned`) and Brot's part (`sponsor_brot_returned`, which
 *          only a void or a house campaign's cancel returns, spec 1.0.5 §5.5; Sprint 33), finalize's Turbo snapshot
 *          (and, since the fix round, its sponsor prize), the Turbo and voucher principal of each `EntrySettled`,
 *          `FeeCollected`'s parts, a creator's cancel (`CampaignCancelled`: Void for `CreatorCancelled`, refunded, the
 *          credit burned or not) and the YES proof's publish time of the last `CampaignResolved` (the late rule's
 *          cut-off). Pure.
 * Version: 0.1.0 (Sprint 33: the returned prize split by the add's parts; 0.0.2, the finalized sponsor prize)
 * Sprint:  31 (indexer v3); 33 (the off-chain half of Sprint 26's rule)
 */
import {
  Currency,
  JOIN_FLAGS,
  Origin,
  Outcome,
  SettleMode,
  Side,
  Status,
  Tier,
  VoidReason,
  type DecodedEvent,
  type EventPayloads,
} from "@brot/sdk/read";

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export type CampaignRowV5 = {
  origin: string;
  tier: string;
  currency: string;
  review_window_secs: number;
  contest_stage1_secs: number;
  contest_stage2_secs: number;
  turbo_surcharge_bps: number;
  turbo_fee_bps: number;
  sponsor_prize_bps: number;
  seeder_until: number;
  credit_used: number;
  question: string;
  question_key: string;
  opening_price_publish_time: number;
  resolved_publish_time: number | null;
  sponsors_count: number;
  sponsor_prize_lamports: string;
  sponsor_brot_lamports: string;
  sponsor_prize_returned: string;
  sponsor_brot_returned: string;
  seeder_yes: string;
  seeder_no: string;
  turbo_yes: string;
  turbo_no: string;
  voucher_yes: string;
  voucher_no: string;
  late_yes: string;
  late_no: string;
  turbo_winning: string | null;
  turbo_losing: string | null;
  turbo_fee: string | null;
  turbo_distributable: string | null;
  turbo_paid_out: string;
  voucher_to_fee: string;
  fee_collected: string | null;
  opening_fee_kept: string | null;
  house_share: string | null;
  turbo_fee_collected: string | null;
  cancelled: number;
  credit_burned: number;
  /** `CampaignFinalized`'s sponsor prize, as the program snapshot it (the fix round); null until finalized. */
  finalized_sponsor_prize_lamports: string | null;
};

/** The columns' own defaults (schema.ts): a Paid SOL opening with no v5 term, every total at zero. */
export const V5_DEFAULTS: CampaignRowV5 = {
  ...{ origin: "Paid", tier: "None", currency: "Sol", review_window_secs: 0, contest_stage1_secs: 0 },
  ...{ contest_stage2_secs: 0, turbo_surcharge_bps: 0, turbo_fee_bps: 0, sponsor_prize_bps: 0, seeder_until: 0 },
  ...{ credit_used: 0, question: "", question_key: "", opening_price_publish_time: 0, resolved_publish_time: null },
  ...{ sponsors_count: 0, sponsor_prize_lamports: "0", sponsor_brot_lamports: "0", sponsor_prize_returned: "0" },
  ...{ seeder_yes: "0", seeder_no: "0", turbo_yes: "0", turbo_no: "0", voucher_yes: "0", voucher_no: "0" },
  ...{ late_yes: "0", late_no: "0", turbo_winning: null, turbo_losing: null, turbo_fee: null },
  ...{ turbo_distributable: null, turbo_paid_out: "0", voucher_to_fee: "0", fee_collected: null },
  ...{ opening_fee_kept: null, house_share: null, turbo_fee_collected: null, cancelled: 0, credit_burned: 0 },
  ...{ finalized_sponsor_prize_lamports: null, sponsor_brot_returned: "0" },
};

/** A sponsor's add, by wallet: its pot part and Brot's part, which its settlement's `prizeReturned` is split by. */
export type PrizeParts = Map<string, { prize: bigint; brot: bigint }>;

/** `returned` split by the add's parts: the pot part first (0, or the pot part), Brot's part with it on a void. */
export function splitReturned(parts: { prize: bigint; brot: bigint }, returned: bigint) {
  const pot = returned < parts.prize ? returned : parts.prize;
  return { pot, brot: returned - pot };
}

/** A `sponsor_prizes` row's add parts, from its lamport strings. */
export const partsOfRow = (row: Record<string, unknown>) => ({
  prize: BigInt(String(row.prize_lamports)),
  brot: BigInt(String(row.brot_lamports)),
});

/** The opening's v5 terms and every total at zero, from its `CampaignOpened`. */
export function v5Opened(o: EventPayloads["CampaignOpened"]): CampaignRowV5 {
  return {
    ...V5_DEFAULTS,
    ...{ origin: Origin[o.origin] ?? "unknown", tier: Tier[o.tier] ?? "unknown" },
    ...{ currency: Currency[o.currency] ?? "unknown", review_window_secs: o.reviewWindowSecs },
    ...{ contest_stage1_secs: o.contestStage1Secs, contest_stage2_secs: o.contestStage2Secs },
    ...{ turbo_surcharge_bps: o.turboSurchargeBps, turbo_fee_bps: o.turboFeeBps },
    ...{ sponsor_prize_bps: o.sponsorPrizeBps, seeder_until: Number(o.seederUntil), credit_used: o.creditUsed ? 1 : 0 },
    ...{ question: o.question, question_key: hex(o.questionKey as Uint8Array) },
    opening_price_publish_time: Number(o.openingPricePublishTime),
  };
}

type Totals = Pick<
  CampaignRowV5,
  {
    [K in keyof CampaignRowV5]: CampaignRowV5[K] extends string ? K : never;
  }[keyof CampaignRowV5]
>;
const add = (row: Totals, field: keyof Totals, amount: bigint) => {
  row[field] = (BigInt(row[field]) + amount).toString();
};

/** A join (`EntryAdded` or `VoucherUsed`): its Turbo, seeder and voucher amounts on its side. */
function join(row: CampaignRowV5, d: EventPayloads["EntryAdded"]): void {
  const yes = d.side === Side.Yes;
  add(row, yes ? "turbo_yes" : "turbo_no", d.turboAmount);
  if ((d.flags & JOIN_FLAGS.seeder) !== 0) add(row, yes ? "seeder_yes" : "seeder_no", d.amount);
  if ((d.flags & JOIN_FLAGS.voucher) !== 0) add(row, yes ? "voucher_yes" : "voucher_no", d.amount);
}

/** The fields of the base row a creator's cancel moves (campaign-row.ts applies them). */
export type CancelMove = { status: string; outcome: string; void_reason: string; settle_mode: string };
export const CANCELLED: CancelMove = {
  status: Status[Status.Settled],
  outcome: Outcome[Outcome.Void],
  void_reason: VoidReason[VoidReason.CreatorCancelled],
  settle_mode: SettleMode[SettleMode.Refund],
};

/** One event's change to the v5 part; `true` for a creator's cancel (the base row moves to `CANCELLED`). `prizes`
 *  holds the opening's adds so far, for a settlement's split (an add in a gap counts the whole return as the pot). */
export function applyV5(row: CampaignRowV5, event: DecodedEvent, prizes: PrizeParts): boolean {
  switch (event.name) {
    case "EntryAdded":
    case "VoucherUsed":
      join(row, event.data);
      return false;
    case "LateTallied":
      add(row, "late_yes", event.data.lateYesAdded);
      add(row, "late_no", event.data.lateNoAdded);
      return false;
    case "CampaignResolved":
      row.resolved_publish_time = Number(event.data.publishTime);
      return false;
    case "SponsorPrizeAdded":
      add(row, "sponsor_prize_lamports", event.data.prizeLamports);
      add(row, "sponsor_brot_lamports", event.data.brotLamports);
      row.sponsors_count = event.data.sponsorsCount;
      prizes.set(event.data.sponsor, { prize: event.data.prizeLamports, brot: event.data.brotLamports });
      return false;
    case "SponsorPrizeSettled": {
      const parts = prizes.get(event.data.sponsor) ?? { prize: event.data.prizeReturned, brot: 0n };
      const back = splitReturned(parts, event.data.prizeReturned);
      add(row, "sponsor_prize_returned", back.pot);
      add(row, "sponsor_brot_returned", back.brot);
      return false;
    }
    case "CampaignFinalized":
      row.turbo_winning = event.data.turboWinning.toString();
      row.turbo_losing = event.data.turboLosing.toString();
      row.turbo_fee = event.data.turboFee.toString();
      row.turbo_distributable = event.data.turboDistributable.toString();
      row.finalized_sponsor_prize_lamports = event.data.sponsorPrizeLamports.toString();
      return false;
    case "EntrySettled":
      add(row, "turbo_paid_out", event.data.turboAmount);
      add(row, "voucher_to_fee", event.data.voucherToFee);
      return false;
    case "FeeCollected":
      row.fee_collected = event.data.amount.toString();
      row.opening_fee_kept = event.data.openingFeeKept.toString();
      row.house_share = event.data.houseShare.toString();
      row.turbo_fee_collected = event.data.turboFee.toString();
      return false;
    case "CampaignCancelled":
      row.cancelled = 1;
      row.credit_burned = event.data.creditBurned ? 1 : 0;
      return true;
    default:
      return false;
  }
}
