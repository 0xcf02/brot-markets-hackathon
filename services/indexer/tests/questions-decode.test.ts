/**
 * Purpose: the indexer decodes what the question expansion adds (QUESTION-FORMATS-SPEC 1.0.2 sections 9 and 15; Sprint
 *          46, lane qs): both sizes of `ConfigChanged` (the formats section's and the mainnet build's), campaigns of
 *          kinds 9 and 10, `VoidReason` 9 `ExponentChanged`; and no route exposes a void's `observed` as a measured
 *          value (red team F8 of Sprint 46 `qp`): a kind 9 `MissedWindow` carries the Clock's slot there, and neither
 *          the activity page nor the closed list shows it, on any kind. Since Sprint 47, kind 19's `observed` (the Cake's
 *          winners' bits) on a YES, a NO and a void: no route shows it, the Cake route's winners come from the Cake.
 *          No cluster.
 * Version: 0.2.0 (Sprint 47: kind 19; 0.1.0, Sprint 46)
 * Sprint:  46 (lane qs); 47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { ReaderKind, SettleMode, VoidReason } from "@brot/sdk/read";
import { ClosedCampaignsSchema } from "@brot/sdk/schemas";

import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { switchTimeline } from "../src/void-class";
import * as K from "./cake-chain";
import { ADDR, closed, finalized, noLive, opened, resolved, scripted, teamSet, txOf } from "./fake-chain";
import { formatsChanged, rawTx, withData } from "./raw-events";

const [C9, C10, C0] = [ADDR(2), ADDR(4), ADDR(5)];
const CLOCK = "SysvarC1ock11111111111111111111111111111111";
const VOTE = ADDR(7);
/** The Clock's slot a tie or a late read records in `observed`. */
const SLOT = 524_000_123n;

const TXS = [
  txOf("a", 5, [teamSet([ADDR(6)])]),
  rawTx("b", 6, [formatsChanged(true)]),
  txOf("c", 10, [opened(C9, { kind: ReaderKind.ClockAtLeast, metricAccount: CLOCK, target: 524_000_000n })]),
  txOf("d", 11, [
    opened(C10, { id: 8n, kind: ReaderKind.StakeShareAtLeast, metricAccount: VOTE, target: 300n, epoch: 1_214n }),
  ]),
  txOf("e", 12, [opened(C0, { id: 9n })]),
  txOf("f", 13, [
    withData(resolved(C9, 1n, 3, ReaderKind.ClockAtLeast), {
      ...{ voidReason: VoidReason.MissedWindow, observedValue: SLOT, readAccount: CLOCK, slot: SLOT },
    }),
  ]),
  txOf("g", 14, [withData(resolved(C0, 1n, 3), { voidReason: VoidReason.ExponentChanged, observedValue: 98_765n })]),
  txOf("h", 15, [finalized(C9, 2n, SettleMode.Refund), closed(C9, 3n)]),
];

async function indexed() {
  const store = openStore(":memory:");
  expect(await createIngest(scripted({ txs: TXS }).rpc, store, { readLive: noLive }).refresh()).toMatchObject({
    gaps: [],
    unknown: 0,
  });
  return store;
}

const get = async (store: ReturnType<typeof openStore>, path: string) =>
  (await handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).json()) as unknown;

describe("the question expansion's events, decoded", () => {
  test("kinds 9 and 10, ExponentChanged and MissedWindow are stored by name", async () => {
    const rows = (await indexed()).db
      .query("SELECT address, kind, outcome, void_reason FROM campaigns ORDER BY address")
      .all() as { address: string; kind: string; outcome: string; void_reason: string | null }[];
    expect(rows.map((r) => [r.address, r.kind, r.outcome, r.void_reason])).toEqual(
      [
        [C9, "ClockAtLeast", "Void", "MissedWindow"],
        [C10, "StakeShareAtLeast", "Unresolved", null],
        [C0, "PriceTouch", "Void", "ExponentChanged"],
      ].sort((a, b) => (a[0]! < b[0]! ? -1 : 1)),
    );
  });

  test("both sizes of ConfigChanged decode; the formats section's P-1 switch is read from the larger", async () => {
    expect(switchTimeline(await indexed()).map((s) => s.on)).toEqual([false, true]);
  });
});

describe("no route exposes a void's observed value as a measured value", () => {
  test("the activity page and the closed list carry no observed value, on a kind 9 tie or a price void", async () => {
    const store = await indexed();
    const pages = [
      await get(store, `/api/v1/campaigns/${C9}/activity`),
      await get(store, `/api/v1/campaigns/${C0}/activity`),
      await get(store, "/api/v1/closed-campaigns"),
      await get(store, "/api/v1/activity"),
    ];
    const closedList = ClosedCampaignsSchema.parse(pages[2]);
    expect(closedList.items.map((i) => [i.campaign, i.state])).toEqual([[C9, "void"]]);
    for (const page of pages) {
      const text = JSON.stringify(page);
      expect(text).not.toMatch(/observed/i);
      expect(text).not.toContain(String(SLOT));
      expect(text).not.toContain("98765");
    }
  });

  // Sprint 47: kind 19's `observed` is the Cake's winners' bits (zero on a void), never a measured value. Each is given
  // a value of its own here, so a route that served it would show it.
  test("a kind 19 YES, NO or void: no route carries its observed, the Cake route included", async () => {
    const [Y, N, V] = [ADDR(2), ADDR(4), ADDR(6)];
    const [KY, KN, KV] = [ADDR(3), ADDR(5), ADDR(7)];
    const life = (n: string, slot: number, at: string, cake: string, outcome: 1 | 2 | 3, observed: bigint) => {
      const [bits, reason] = [[0, 1, 2, 0][outcome]!, outcome === 3 ? VoidReason.StaleFeed : undefined];
      const verdict = [
        K.cakeResolved(cake, at, 1n, bits, reason),
        K.resolvedCake(at, 1n, outcome, { observed, reason }),
      ];
      return [
        K.txWith(n[0]!, slot, [K.cakeCreated(cake, at), K.openedCake(at, cake, { id: BigInt(slot) })], [cake, at]),
        K.txWith(n[1]!, slot + 1, verdict, [cake, at]),
        txOf(n[2]!, slot + 2, [finalized(at, 2n, SettleMode.Refund), closed(at, 3n)]),
      ];
    };
    const txs = [
      ...life("abc", 10, Y, KY, 1, 98_761n),
      ...life("def", 20, N, KN, 2, 98_762n),
      ...life("ghi", 30, V, KV, 3, 98_763n),
    ];
    const store = openStore(":memory:");
    expect((await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh()).gaps).toEqual([]);
    const pages = [await get(store, "/api/v1/closed-campaigns"), await get(store, "/api/v1/activity")];
    for (const at of [Y, N, V])
      pages.push(
        await get(store, `/api/v1/campaigns/${at}/activity`),
        await get(store, `/api/v1/campaigns/${at}/cake`),
      );
    expect(
      ClosedCampaignsSchema.parse(pages[0])
        .items.map((i) => i.campaign)
        .sort(),
    ).toEqual([Y, N, V].sort());
    for (const page of pages) expect(JSON.stringify(page)).not.toMatch(/observed|9876/i);
    const cakes = pages.slice(2).filter((_, i) => i % 2 === 1) as { result: { winners: number[] } }[];
    expect(cakes.map((c) => c.result.winners)).toEqual([[0], [1], []]);
  });
});
