/**
 * Purpose: what a service reads, split from what a build offers (Sprint 57, A4; QUESTION-FAMILY-BEFORE-MAINNET; the Sprint
 *          56 red team's M2): `READ_LISTS` is each cluster's list joined with the other's, so the mainnet read list holds
 *          every event and flag the devnet build has, while `CLUSTERS`, the offer list, stays the build's own; a void's
 *          class read in mode `"read"` on mainnet is the devnet build's (P-1's byte applied) and in mode `"offer"` (the
 *          default, the site's and the summary's) is the mainnet build's, unchanged; reading ahead changes nothing for
 *          today's mainnet accounts (every captured campaign holds the byte at 0) or events (the old program writes
 *          neither offset 765 nor an event of 45 and up); an upgraded program's byte, at 1, is read. No binary.
 * Version: 0.1.0
 * Sprint:  57 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";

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
      const read = R.READ_LISTS[cluster];
      for (const build of ["devnet", "mainnet"] as const)
        for (const key of ["events", "instructions", "accountTags", "voidReasons", "configChanges"] as const)
          for (const n of R.CLUSTERS[build][key])
            expect([cluster, key, n, read[key].includes(n as never)]).toEqual([cluster, key, n, true]);
      expect([cluster, read.readsPriceFailureByte, read.questionEnums]).toEqual([cluster, true, true]);
    }
    expect(R.clusterReadsEvent("mainnet", 45)).toBe(true);
    expect(R.clusterReadsEvent("mainnet", 64)).toBe(true);
    expect(R.clusterReadsEvent("devnet", 45)).toBe(true);
  });

  test("what a build offers is untouched: the offer lists are the build's own, and the default mode is offer", () => {
    expect(R.clusterHasEvent("mainnet", 45)).toBe(false);
    expect(R.CLUSTERS.mainnet.readsPriceFailureByte).toBe(false);
    expect(R.CLUSTERS.mainnet.events.every((e) => e < R.FIRST_EXPANSION.event)).toBe(true);
    expect(R.listFor("mainnet")).toBe(R.CLUSTERS.mainnet);
    expect(R.listFor("mainnet", "offer")).toBe(R.CLUSTERS.mainnet);
    expect(R.listFor("mainnet", "read")).toBe(R.READ_LISTS.mainnet);
    expect(R.listFor("devnet", "read").events).toEqual(R.CLUSTERS.devnet.events);
  });

  test("the read list drops nothing the build has: a number of the offer list is in the read list, sorted", () => {
    for (const cluster of ["devnet", "mainnet"] as const) {
      const events = [...R.READ_LISTS[cluster].events];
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

describe("reading ahead changes nothing for today's mainnet", () => {
  type Captured = { address: string };
  type Record = { campaigns: Captured[]; accounts: { [a: string]: { owner: string } } };
  const DIR = "tests/fixtures";
  const record = JSON.parse(readFileSync(`${DIR}/campaigns-v5.json`, "utf8")) as Record;

  test("every captured campaign, byte at 0: each reason, verdict and return is the same in both modes on both clusters", () => {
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
    const below = R.READ_LISTS.mainnet.events.filter((e) => e < R.FIRST_EXPANSION.event);
    expect(below).toEqual([...R.CLUSTERS.mainnet.events]);
  });
});
