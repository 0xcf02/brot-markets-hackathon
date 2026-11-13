/**
 * Purpose: the read API's v5 DTO (V5-PROGRAM-SPEC 1.0 §9.5; Sprint 31), no cluster: a Batch campaign with a Turbo pool,
 *          seeders, voucher principal and two open prizes (a third party's and the creator's own) parses with
 *          `CampaignDetailSchema`, every amount from the account and its `PrizeSponsor`s, the prizes in the order they
 *          were added, the creator's own marked, the pot parts and Brot's parts returned apart (Sprint 33); and no route
 *          takes a wallet (`?wallet=` is a 400).
 * Version: 0.0.2 (Sprint 33: Brot's parts)
 * Sprint:  31 (the API DTOs); 33
 */
import { describe, expect, test } from "bun:test";
import {
  Origin,
  Outcome,
  ReaderKind,
  SettleMode,
  Status,
  Tier,
  type Campaign,
  type PrizeSponsor,
} from "@brot/sdk/read";
import { CampaignDetailSchema, CampaignListSchema } from "@brot/sdk/schemas";

import { toCampaign } from "../src/dto";
import { createHandler } from "../src/routes";
import type { Row, Snapshot } from "../src/snapshot";
import type { Store } from "../src/store";
import { ZERO_CAMPAIGN } from "./campaign-kit";

const AT = (c: string) => `${"1".repeat(31)}${c}`;
const [ADDRESS, CREATOR, SPONSOR] = [AT("2"), AT("C"), AT("S")];
const campaign = {
  ...ZERO_CAMPAIGN,
  ...{ id: 5n, kind: ReaderKind.PriceTouch, status: Status.Open, outcome: Outcome.Unresolved, creator: CREATOR },
  ...{ origin: Origin.Credit, tier: Tier.Batch, creditUsed: true, minEntryLamports: 10_000_000n },
  ...{ opensAt: 1_800_000_000n, entriesCloseAt: 1_800_090_000n, deadlineAt: 1_800_100_000n, metricAccount: AT("9") },
  ...{ reviewWindowSecs: 21_600, contestStage1Secs: 86_400, contestStage2Secs: 172_800, seederUntil: 1_800_045_000n },
  ...{ sponsorsCount: 1, sponsorsOpen: 2, sponsorPrizeBps: 8_000, sponsorPrizeLamports: 6_000_000_000n },
  ...{ sponsorPrizeReturned: 2_000_000_000n, sponsorBrotLamports: 1_500_000_000n, sponsorBrotReturned: 500_000_000n },
  ...{ seederYes: 5_000_000_000n, seederNo: 4_000_000_000n, turboSurchargeBps: 500, turboFeeBps: 2_000 },
  ...{ turboYes: 50_000_000n, turboNo: 25_000_000n, voucherNo: 20_000_000n, feeBps: 1_000, oneSidedFeeBps: 100 },
} as Campaign;
const prize = (sponsor: string, addedAt: bigint, prizeLamports: bigint): PrizeSponsor =>
  ({
    ...{ tag: 9, version: 1, bump: 255, campaign: ADDRESS, sponsor, usd: 500n, prizeLamports },
    ...{ brotLamports: prizeLamports / 4n, addedAt, settled: false, reserved: new Uint8Array(0) },
  }) as unknown as PrizeSponsor;
const view = { state: "Open", closedBecause: null, contested: false, reviewEndsAt: null, windowEnded: false };
const snap = {
  ...{ takenAt: "2026-10-25T06:00:00.000Z", asOfSlot: 500n, chain: { slot: 500n, epoch: 7n, unixTimestamp: 1n } },
  rows: [{ address: ADDRESS, campaign, view }],
  sponsors: new Map([
    [ADDRESS, [prize(SPONSOR, 1_800_000_200n, 4_000_000_000n), prize(CREATOR, 1_800_000_100n, 2_000_000_000n)]],
  ]),
} as unknown as Snapshot;
const store: Store = { current: () => snap, lastError: () => null, refresh: async () => {} };
const get = (path: string) =>
  createHandler(store, { corsOrigin: "*", cluster: "devnet" })(new Request(`http://api.test${path}`));

describe("the read API's v5 campaign", () => {
  test("tier, origin, schedule, sponsors, seeders, Turbo and vouchers, shaped as the schema says", async () => {
    const response = await get(`/api/v1/campaigns/${ADDRESS}`);
    const { campaign: c } = CampaignDetailSchema.parse(await response.json());
    expect(c).toMatchObject({ origin: "Credit", tier: "Batch", currency: "Sol", credit_used: true });
    expect(c.min_entry_lamports).toBe("10000000");
    expect(c.schedule).toEqual({
      ...{ opens_at: "1800000000", entries_close_at: "1800090000", deadline_at: "1800100000" },
      ...{ review_window_secs: 21_600, contest_stage1_secs: 86_400, contest_stage2_secs: 172_800 },
      seeder_until: "1800045000",
    });
    expect(c.sponsors).toMatchObject({ count: 1, open: 2, prize_bps: 8_000, prize_lamports: "6000000000" });
    // Sprint 33: the pot parts and Brot's parts apart, and what was returned of each.
    expect(c.sponsors).toMatchObject({ returned_lamports: "2000000000", brot_lamports: "1500000000" });
    expect(c.sponsors.brot_returned_lamports).toBe("500000000");
    expect(c.sponsors.items.map((p) => [p.sponsor, p.is_creator, p.prize_lamports])).toEqual([
      [CREATOR, true, "2000000000"],
      [SPONSOR, false, "4000000000"],
    ]);
    expect(c.seeders).toEqual({ yes: "5000000000", no: "4000000000" });
    expect(c.turbo).toMatchObject({ surcharge_bps: 500, fee_bps: 2_000, yes: "50000000", no: "25000000", fee: "0" });
    expect(c.vouchers).toMatchObject({ no: "20000000", to_fee: "0" });
    CampaignListSchema.parse(await (await get("/api/v1/campaigns")).json());
  });

  test("no route takes a wallet: a wallet parameter is refused", async () => {
    expect((await get(`/api/v1/campaigns?wallet=${SPONSOR}`)).status).toBe(400);
    expect((await get(`/api/v1/leaderboard?wallet=${SPONSOR}`)).status).not.toBe(200);
  });
});

describe("the read API's settle mode (2026-11-13)", () => {
  test("null until finalized, then the program's mode, so a refund is never shown as a payout", async () => {
    const { campaign: open } = CampaignDetailSchema.parse(await (await get(`/api/v1/campaigns/${ADDRESS}`)).json());
    expect(open.settle_mode).toBeNull();
    const row = (settleMode: SettleMode) =>
      ({ address: ADDRESS, campaign: { ...campaign, status: Status.Settling, settleMode }, view }) as unknown as Row;
    expect(toCampaign(row(SettleMode.OneSided)).settle_mode).toBe("OneSided");
    expect(toCampaign(row(SettleMode.Refund)).settle_mode).toBe("Refund");
    expect(toCampaign(row(SettleMode.Split)).settle_mode).toBe("Split");
  });
});
