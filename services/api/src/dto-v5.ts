/**
 * Purpose: the v5 fields of a campaign's JSON (V5-PROGRAM-SPEC 1.0 §3.3, §5.1 to §5.8, §9.5; Sprint 31), shaped as
 *          @brot/sdk/schemas's `CampaignV5Fields` (read-api-v5.ts), from the campaign account and its `PrizeSponsor`
 *          accounts in the snapshot: how it was opened (origin, tier, currency, a Levain credit), its minimum entry,
 *          its schedule, its added prizes (the pot parts and Brot's parts, and what was returned of each: Brot's only
 *          on a void or a house campaign's cancel, Sprint 33), its seeders, its Turbo pool and its voucher principal.
 *          Amounts as lamport strings, as the rest of the DTO. The team label's source is dto.ts's.
 * Version: 0.0.2 (Sprint 33: Brot's parts of the added prizes)
 * Sprint:  31 (the API DTOs); 33
 */
import { Currency, Origin, Tier, type Campaign, type PrizeSponsor } from "@brot/sdk/read";

const named = <T extends string>(names: Record<number, string>, value: number, known: readonly T[]): T | "unknown" => {
  const name = names[value];
  return name !== undefined && (known as readonly string[]).includes(name) ? (name as T) : "unknown";
};
const s = (value: bigint) => value.toString();

/** The fields, from the account; `sponsors` are its `PrizeSponsor` accounts still on-chain. */
export function v5Fields(c: Campaign, sponsors: readonly PrizeSponsor[]) {
  return {
    origin: named(Origin, c.origin, ["Paid", "Credit", "House"] as const),
    tier: named(Tier, c.tier, ["None", "Loaf", "Batch", "Bakery"] as const),
    currency: named(Currency, c.currency, ["Sol", "Usdc"] as const),
    credit_used: c.creditUsed,
    min_entry_lamports: s(c.minEntryLamports),
    schedule: {
      ...{ opens_at: s(c.opensAt), entries_close_at: s(c.entriesCloseAt), deadline_at: s(c.deadlineAt) },
      ...{ review_window_secs: c.reviewWindowSecs, contest_stage1_secs: c.contestStage1Secs },
      ...{ contest_stage2_secs: c.contestStage2Secs, seeder_until: s(c.seederUntil < 0n ? 0n : c.seederUntil) },
    },
    sponsors: {
      ...{ count: c.sponsorsCount, open: c.sponsorsOpen, prize_bps: c.sponsorPrizeBps },
      ...{ prize_lamports: s(c.sponsorPrizeLamports), returned_lamports: s(c.sponsorPrizeReturned) },
      ...{ brot_lamports: s(c.sponsorBrotLamports), brot_returned_lamports: s(c.sponsorBrotReturned) },
      items: [...sponsors]
        .sort((a, b) => (a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : a.sponsor < b.sponsor ? -1 : 1))
        .map((p) => ({
          ...{ sponsor: p.sponsor.toString(), is_creator: p.sponsor === c.creator, usd: s(p.usd) },
          ...{ prize_lamports: s(p.prizeLamports), brot_lamports: s(p.brotLamports) },
          ...{ added_at: s(p.addedAt < 0n ? 0n : p.addedAt), settled: p.settled },
        })),
    },
    seeders: { yes: s(c.seederYes), no: s(c.seederNo) },
    turbo: {
      ...{ surcharge_bps: c.turboSurchargeBps, fee_bps: c.turboFeeBps, yes: s(c.turboYes), no: s(c.turboNo) },
      ...{ late_yes: s(c.lateTurboYes), late_no: s(c.lateTurboNo), fee: s(c.turboFee) },
      ...{ distributable: s(c.turboDistributable), paid_out: s(c.turboPaidOut) },
    },
    vouchers: {
      ...{ yes: s(c.voucherYes), no: s(c.voucherNo), late_yes: s(c.lateVoucherYes) },
      ...{ late_no: s(c.lateVoucherNo), to_fee: s(c.voucherToFee) },
    },
  };
}
