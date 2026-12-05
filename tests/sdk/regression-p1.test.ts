/**
 * Purpose: the regression proof's SDK half (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint 45's definition of done):
 *          every campaign of the v5 devnet capture (tests/fixtures/campaigns-v5.json, the program lane's), decoded by the
 *          SDK from its captured bytes, holds P-1's byte at 0 as the capture recorded, so the SDK classes every void
 *          reason on it exactly as before P-1 on both clusters, says the same opening fee's way for the void the captured
 *          layer reaches (`StaleFeed`, a refund: Brot keeps it), and puts its feed in no window (each is a feed priced
 *          around the clock), so neither the box's hours nor the page's flag touch it. tests/brot/regression-v5.test.ts
 *          is the on-chain half. Needs no binary. Filter: `bun test tests/ -t "the regression proof, in the SDK"`.
 *          Since Sprint 49 it reads every capture set on disk, the latest and the one before it
 *          (tests/fixtures/previous-campaigns-v5.json, kept by lane qp since Sprint 48), each file held to its record's
 *          SHA-256 first; a file the previous set shares with the latest is kept once, under the latest's name.
 * Version: 0.2.0 (Sprint 49: both capture sets; 0.1.1, Sprint 47, lane qp's shared commit: the feed's hours checked
 *          for the kinds that read a feed)
 * Sprint:  45 (lane qw); 47; 49
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";

import { closedDeadlineOf } from "../../app/features/feed-hours/closed-days";

type Captured = { address: string; kind: number; p1Byte?: number };
type CaptureRecord = { campaigns: Captured[]; accounts: Record<string, { owner: string; sha256: string }> };
const DIR = "tests/fixtures";
/** The capture sets, newest first, as scripts/capture-fixtures-campaigns-sets.ts writes them. */
const SETS = [
  { name: "latest", prefix: "campaigns-v5-", record: "campaigns-v5.json" },
  { name: "previous", prefix: "previous-campaigns-v5-", record: "previous-campaigns-v5.json" },
] as const;
const read = (record: string) => JSON.parse(readFileSync(`${DIR}/${record}`, "utf8")) as CaptureRecord;
/** An account's bytes in a set: its own file, or the latest's when the two sets share it byte for byte. */
function bytesOf(set: (typeof SETS)[number], address: string): Uint8Array {
  const own = `${DIR}/${set.prefix}${address}.bin`;
  return new Uint8Array(readFileSync(existsSync(own) ? own : `${DIR}/${SETS[0].prefix}${address}.bin`));
}
const REASONS = Object.values(R.VoidReason).filter((v): v is R.VoidReason => typeof v === "number");

describe("the regression proof, in the SDK", () => {
  test("both capture sets are on disk, and the previous one adds campaigns the latest lacks", () => {
    expect(SETS.map((s) => existsSync(`${DIR}/${s.record}`))).toEqual([true, true]);
    const latest = new Set(read(SETS[0].record).campaigns.map((k) => k.address));
    expect(read(SETS[1].record).campaigns.filter((k) => !latest.has(k.address)).length).toBeGreaterThan(0);
  });

  for (const set of SETS) {
    test(`the ${set.name} set: each campaign decodes, holds 0, and classes every void as before`, () => {
      const record = read(set.record);
      expect(record.campaigns.length).toBeGreaterThan(0);
      for (const k of record.campaigns) {
        const data = bytesOf(set, k.address);
        expect([k.address, createHash("sha256").update(data).digest("hex")]).toEqual([
          k.address,
          record.accounts[k.address].sha256,
        ]);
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
  }
});
