/**
 * Purpose: what a service reads, split from what a build offers (Sprint 57, A4; QUESTION-FAMILY-BEFORE-MAINNET; the Sprint
 *          56 red team's M2), through `@brot/sdk/service-read`: `READ_LISTS` is each cluster's list joined with the other's, so the
 *          mainnet read list holds every event the devnet build has, in a narrow type with nothing a send could take, while
 *          `CLUSTERS`, the offer list, stays the build's own; a void's class read in mode `"read"` on mainnet is the devnet
 *          build's (P-1's byte applied) and in mode `"offer"` (the default, the site's and the summary's) is the mainnet build's,
 *          unchanged; an event is "ahead of the build" when a service reads it and the build lacks it; reading ahead changes
 *          nothing for the captured campaigns (DEVNET v5 captures holding the byte at 0; the mainnet program was never deployed,
 *          so its real guard is the source-level tests named below) and an upgraded program's byte, at 1, is read. No binary.
 * Version: 0.2.0 (the fix round: the narrow read list, the new names, the house-Cake note; 0.1.0)
 * Sprint:  57 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";
import * as S from "@brot/sdk/service-read";

const REASONS = Object.values(R.VoidReason).filter((v): v is R.VoidReason => typeof v === "number");
const KINDS = [R.ReaderKind.PriceTouch, R.ReaderKind.PriceAtClose, R.ReaderKind.SupplyAtMost, R.ReaderKind.CakeAnswer];

function campaign(kind: number, reason: R.VoidReason, byte: number, origin = R.Origin.Paid) {
  const reserved = new Uint8Array(259);
  reserved[0] = byte;
  return { kind, voidReason: reason, reserved, origin };
}

describe("the read lists", () => {
  test("each cluster's read list is the union of both builds: the mainnet one holds all the expansion has", () => {
    for (const cluster of ["devnet", "mainnet"] as const) {
      const read = S.readListOf(cluster);
      for (const build of ["devnet", "mainnet"] as const)
        for (const key of ["events", "accountTags", "voidReasons", "configChanges", "knownKinds"] as const)
          for (const n of R.CLUSTERS[build][key])
            expect([cluster, key, n, read[key].includes(n as never)]).toEqual([cluster, key, n, true]);
      expect([cluster, read.readsPriceFailureByte]).toEqual([cluster, true]);
    }
    expect(S.serviceReadsEvent("mainnet", 45)).toBe(true);
    expect(S.serviceReadsEvent("mainnet", 64)).toBe(true);
    expect(S.serviceReadsEvent("devnet", 45)).toBe(true);
    expect(S.serviceReadsEvent("mainnet", 250)).toBe(false); // an event the SDK does not decode is on no list
  });

  test("the read list has only what a decoder reads: nothing a send could take (no instruction, reader kind, kind mask or window)", () => {
    for (const cluster of ["devnet", "mainnet"] as const) {
      expect(Object.keys(S.readListOf(cluster)).sort()).toEqual(
        ["accountTags", "configChanges", "events", "knownKinds", "readsPriceFailureByte", "voidReasons"].sort(),
      );
      for (const key of ["instructions", "readerKinds", "kindBits", "feedWindows", "questionEnums"])
        expect([cluster, key, key in S.readListOf(cluster)]).toEqual([cluster, key, false]);
    }
  });

  test("what a build offers is untouched: the offer lists are the build's own, and the default mode is offer", () => {
    expect(R.clusterHasEvent("mainnet", 45)).toBe(false);
    expect(R.CLUSTERS.mainnet.readsPriceFailureByte).toBe(false);
    expect(R.CLUSTERS.mainnet.events.every((e) => e < R.FIRST_EXPANSION.event)).toBe(true);
    expect([S.appliesPriceFailureByte("mainnet"), S.appliesPriceFailureByte("mainnet", "offer")]).toEqual([
      false,
      false,
    ]);
    expect(S.appliesPriceFailureByte("mainnet", "read")).toBe(true);
    expect(S.appliesPriceFailureByte("devnet")).toBe(true);
    expect(S.readListOf("devnet").events).toEqual(R.CLUSTERS.devnet.events);
  });

  test("an event ahead of the build: read by a mainnet service, absent from the mainnet build, never on devnet", () => {
    expect([
      S.eventAheadOfBuild("mainnet", 45),
      S.eventAheadOfBuild("mainnet", 64),
      S.eventAheadOfBuild("mainnet", 44),
    ]).toEqual([...[true, true, false]]);
    for (const d of R.CLUSTERS.devnet.events) expect([d, S.eventAheadOfBuild("devnet", d)]).toEqual([d, false]);
    for (const d of R.CLUSTERS.mainnet.events) expect([d, S.eventAheadOfBuild("mainnet", d)]).toEqual([d, false]);
  });

  test("the read list is sorted and without repeats", () => {
    for (const cluster of ["devnet", "mainnet"] as const) {
      const events = [...S.readListOf(cluster).events];
      expect(events).toEqual([...events].sort((a, b) => a - b));
      expect(new Set(events).size).toBe(events.length);
    }
  });
});

describe("a void's class in each mode", () => {
  test("every kind, reason and byte: read mode on mainnet is the devnet build's answer, offer mode the mainnet build's", () => {
    for (const kind of KINDS)
      for (const reason of REASONS)
        for (const byte of [0, 1]) {
          const c = campaign(kind, reason, byte);
          const label = [kind, reason, byte];
          const devnet = R.campaignVoidClass(c, "devnet");
          expect([...label, R.campaignVoidClass(c, "mainnet", "read")]).toEqual([...label, devnet]);
          expect([...label, R.campaignVoidClass(c, "devnet", "read")]).toEqual([...label, devnet]);
          expect([...label, R.campaignVoidClass(c, "mainnet", "offer")]).toEqual([...label, R.voidClassOf(reason)]);
          expect([...label, R.campaignVoidClass(c, "mainnet")]).toEqual([...label, R.voidClassOf(reason)]);
        }
  });

  test("an upgraded program's byte at 1: a Pyth failure is a house failure in read mode on mainnet, its opening fee back", () => {
    const c = campaign(R.ReaderKind.PriceTouch, R.VoidReason.StaleFeed, 1);
    expect([R.campaignVoidClass(c, "mainnet", "read"), R.campaignVoidClass(c, "mainnet")]).toEqual([
      "HouseFailure",
      "OutsideCause",
    ]);
    expect([R.priceFailureHouse(c, "mainnet", "read"), R.priceFailureHouse(c, "mainnet")]).toEqual([true, false]);
    const stored = { ...c, outcome: R.Outcome.Void, settleMode: R.SettleMode.Refund } as unknown as R.Campaign;
    const filled = { ...stored, prizeLamports: 400n, openingFeeLamports: 100n } as R.Campaign;
    expect(R.storedVerdict(filled, "mainnet", "read")).toEqual({ kind: "Void", voidClass: "HouseFailure" });
    expect(R.storedVerdict(filled, "mainnet")).toEqual({ kind: "Void", voidClass: "OutsideCause" });
    expect(R.prizeReturnOf(filled, "mainnet", "read")).toEqual({ prize: 400n, openingFee: 100n });
    expect(R.prizeReturnOf(filled, "mainnet")).toEqual({ prize: 400n, openingFee: 0n });
  });
});

describe("reading ahead changes nothing for today's mainnet program", () => {
  // The mainnet program was never deployed, so there is no mainnet account to capture: the records below are DEVNET v5 captures,
  // which hold P-1's byte at 0 as the mainnet build writes it. The real guards are at the source: tests/sdk/contract-p1.test.ts
  // (P-1's files are behind `question-formats`, which `mainnet` refuses) and tests/sdk/clusters.test.ts (events 45 and up are
  // gated modules). The house-Cake rule needs no byte: it is unreachable on mainnet only because that build knows no kind 19.
  test("the mainnet build knows no kind 19 and emits no event of 45 and up, so the house-Cake rule and P-1's byte cannot occur", () => {
    expect(R.clusterKnowsKind("mainnet", R.ReaderKind.CakeAnswer)).toBe(false);
    expect(R.CLUSTERS.mainnet.readsPriceFailureByte).toBe(false);
    const house = { ...campaign(R.ReaderKind.CakeAnswer, R.VoidReason.UnreadableAccount, 0, R.Origin.House) };
    // In read mode the rule answers; in offer mode on mainnet it does not: they differ only for a kind the build cannot open.
    expect([R.campaignVoidClass(house, "mainnet", "read"), R.campaignVoidClass(house, "mainnet")]).toEqual([
      "HouseFailure",
      "OutsideCause",
    ]);
  });

  type Captured = { address: string };
  type Record = { campaigns: Captured[]; accounts: { [a: string]: { owner: string } } };
  const DIR = "tests/fixtures";
  const record = JSON.parse(readFileSync(`${DIR}/campaigns-v5.json`, "utf8")) as Record;

  test("every captured devnet campaign, byte at 0: each reason, verdict and return is the same in both modes on both clusters", () => {
    expect(record.campaigns.length).toBeGreaterThan(0);
    for (const k of record.campaigns) {
      const data = new Uint8Array(readFileSync(`${DIR}/campaigns-v5-${k.address}.bin`));
      const c = R.decodeCampaign({ owner: record.accounts[k.address]!.owner, data });
      expect([k.address, c.reserved[0]]).toEqual([k.address, 0]);
      for (const cluster of ["devnet", "mainnet"] as const)
        for (const reason of REASONS) {
          const voided = { ...c, voidReason: reason, outcome: R.Outcome.Void, settleMode: R.SettleMode.Refund };
          const label = [k.address, cluster, reason];
          expect([...label, R.campaignVoidClass(voided, cluster, "read")]).toEqual([
            ...label,
            R.campaignVoidClass(voided, cluster),
          ]);
          expect([...label, R.storedVerdict(voided, cluster, "read")]).toEqual([
            ...label,
            R.storedVerdict(voided, cluster),
          ]);
          expect([...label, R.prizeReturnOf(voided, cluster, "read")]).toEqual([
            ...label,
            R.prizeReturnOf(voided, cluster),
          ]);
        }
    }
  });

  test("the old mainnet program emits no event of 45 and up: the mainnet offer list's events are the read list's below 45", () => {
    const below = S.READ_LISTS.mainnet.events.filter((e) => e < R.FIRST_EXPANSION.event);
    expect(below).toEqual([...R.CLUSTERS.mainnet.events]);
  });
});
