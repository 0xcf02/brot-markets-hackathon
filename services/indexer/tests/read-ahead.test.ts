/**
 * Purpose: the indexer reads ahead of the program (Sprint 57, A4; QUESTION-FORMATS-SPEC 1.0.10 section 18, item 10), on a
 *          mainnet-configured indexer: a Pyth void under P-1's switch (an upgraded program's `ConfigChanged` with the
 *          formats section) is a house failure in the stored class, the pending fees and the KPIs, as a devnet indexer
 *          has it; a history with no `ConfigChanged`, with the mainnet build's short one (a team change) or with the long one
 *          at 0 classes as before, so reading ahead changes nothing there. The events' own read-ahead and the ahead-of-build
 *          notice are tests/unknown-events.test.ts's, and the start check is tests/cluster-check.test.ts's.
 * Version: 0.2.0 (the fix round: the mainnet build's short ConfigChanged, the header says only what is tested; 0.1.0)
 * Sprint:  57 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { ReaderKind, VoidReason, campaignVoidClass } from "@brot/sdk/read";

import { pending } from "../src/admin/pending";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { computeKpis } from "../src/kpis";
import { storedVoidClass, switchTimeline } from "../src/void-class";
import { ADDR, noLive, opened, resolved, scripted, teamSet, txOf } from "./fake-chain";
import { formatsChanged, rawTx, withData } from "./raw-events";

const C = ADDR(2);

/** An opening and its StaleFeed void, ingested as `cluster`; `formats`: the config change before it (P-1's switch, or the mainnet build's short one), if any. */
async function history(cluster: "devnet" | "mainnet", formats: boolean | "short" | null) {
  const voided = withData(resolved(C, 1n, 3, ReaderKind.PriceTouch), { voidReason: VoidReason.StaleFeed });
  const txs = [
    ...(formats === null
      ? []
      : [formats === "short" ? txOf("a", 5, [teamSet([ADDR(9)])]) : rawTx("a", 5, [formatsChanged(formats, true)])]),
    txOf("b", 10, [opened(C)]),
    txOf("c", 11, [voided]),
  ];
  const store = openStore(":memory:");
  expect((await createIngest(scripted({ txs }).rpc, store, { readLive: noLive, cluster }).refresh()).gaps).toEqual([]);
  const row = store.db.query("SELECT address, opening, kind, void_reason FROM campaigns").get() as never;
  return { store, classOf: (as: "devnet" | "mainnet") => storedVoidClass(store, switchTimeline(store), row, as) };
}

describe("a mainnet-configured indexer, ahead of the program", () => {
  test("an upgraded program's switch at 1: the class, the pending fees and the KPIs are the devnet indexer's", async () => {
    const [mainnet, devnet] = [await history("mainnet", true), await history("devnet", true)];
    expect([mainnet.classOf("mainnet"), devnet.classOf("devnet")]).toEqual(["HouseFailure", "HouseFailure"]);
    // The opening fee (0.5 SOL) goes back on a house failure, so none of it is Brot's pending.
    expect(pending(mainnet.store, "mainnet").recorded).toBe("0");
    expect(pending(mainnet.store, "mainnet")).toEqual(pending(devnet.store, "devnet"));
    expect(computeKpis(mainnet.store, [], 1_800_000_000, "mainnet")).toEqual(
      computeKpis(devnet.store, [], 1_800_000_000, "devnet"),
    );
    expect(computeKpis(mainnet.store, [], 1_800_000_000, "mainnet").resolution).toMatchObject({ house_failures: 1 });
  });

  test("today's mainnet history (no formats section, or the switch at 0): an outside cause, as the build alone said", async () => {
    for (const formats of [null, "short", false] as const) {
      const old = await history("mainnet", formats);
      expect([formats, old.classOf("mainnet")]).toEqual([formats, "OutsideCause"]);
      expect(pending(old.store, "mainnet")).toMatchObject({ recorded: "500000000", recorded_campaigns: "1" });
      expect(computeKpis(old.store, [], 1_800_000_000, "mainnet").resolution).toMatchObject({ house_failures: 0 });
    }
    // The SDK's offer mode for the same stored campaign (the site's) answers the same on mainnet.
    const reserved = new Uint8Array(259);
    expect(campaignVoidClass({ kind: 0, voidReason: VoidReason.StaleFeed, reserved, origin: 0 }, "mainnet")).toBe(
      "OutsideCause",
    );
  });
});
