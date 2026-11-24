/**
 * Purpose: the regression proof's SDK half (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint 45's definition of done):
 *          every campaign of the v5 devnet capture (tests/fixtures/campaigns-v5.json, the program lane's), decoded by the
 *          SDK from its captured bytes, holds P-1's byte at 0 as the capture recorded, so the SDK classes every void
 *          reason on it exactly as before P-1 on both clusters, says the same opening fee's way for the void the captured
 *          layer reaches (`StaleFeed`, a refund: Brot keeps it), and puts its feed in no window (each is a feed priced
 *          around the clock), so neither the box's hours nor the page's flag touch it. tests/brot/regression-v5.test.ts
 *          is the on-chain half. Needs no binary. Filter: `bun test tests/ -t "the regression proof, in the SDK"`.
 * Version: 0.1.1 (Sprint 47, lane qp's shared commit: the feed's hours checked for the kinds that read a feed)
 * Sprint:  45 (lane qw); 47
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";

import { closedDeadlineOf } from "../../app/features/feed-hours/closed-days";

type Captured = { address: string; kind: number; p1Byte?: number };
const DIR = "tests/fixtures";
const record = JSON.parse(readFileSync(`${DIR}/campaigns-v5.json`, "utf8")) as {
  campaigns: Captured[];
  accounts: Record<string, { owner: string }>;
};
const REASONS = Object.values(R.VoidReason).filter((v): v is R.VoidReason => typeof v === "number");

describe("the regression proof, in the SDK", () => {
  test("each captured campaign decodes, holds 0, and classes every void as before on both clusters", () => {
    expect(record.campaigns.length).toBeGreaterThan(0);
    for (const k of record.campaigns) {
      const data = new Uint8Array(readFileSync(`${DIR}/campaigns-v5-${k.address}.bin`));
      const c = R.decodeCampaign({ owner: record.accounts[k.address].owner, data });
      expect([k.address, c.kind, c.reserved[0], k.p1Byte ?? 0]).toEqual([k.address, k.kind, 0, 0]);
      for (const cluster of ["devnet", "mainnet"] as const) {
        expect(R.priceFailureHouse(c, cluster)).toBe(false);
        for (const reason of REASONS) {
          const got = R.campaignVoidClass({ ...c, voidReason: reason }, cluster);
          expect([k.address, cluster, reason, got]).toEqual([k.address, cluster, reason, R.voidClassOf(reason)]);
        }
        // The captured layer's void: a stale feed, settled as a refund. Brot keeps the opening fee, as before.
        const voided = {
          ...c,
          outcome: R.Outcome.Void,
          voidReason: R.VoidReason.StaleFeed,
          settleMode: R.SettleMode.Refund,
        };
        expect(R.storedVerdict(voided, cluster)).toEqual({ kind: "Void", voidClass: "OutsideCause" });
        expect(R.prizeReturnOf(voided, cluster)).toEqual({ prize: c.prizeLamports, openingFee: 0n });
        // A price campaign's feed is priced around the clock; another kind names no feed (Sprint 47's capture holds
        // two kind 1 campaigns).
        if (R.readsFeed(c.kind)) expect(R.feedHoursOf(cluster, R.bytesToHex(c.feedId))).toBe("AroundTheClock");
      }
      expect(closedDeadlineOf(c, "devnet")).toBeNull();
    }
  });
});
