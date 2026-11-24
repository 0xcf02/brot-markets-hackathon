/**
 * Purpose: the Cake's events in the indexer and its read route (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4, 4.1 and 9;
 *          Sprint 47, lane qs), on the indexer's fake chain with no cluster: the four events are stored with no campaign
 *          and under their Cake, so they never enter the campaign's `seq`, rows or activity page; the route answers a
 *          kind 19 opening's Cake (its format, subjects, flags, moments, records with the derived `stale` and
 *          `exponent_changed` marks, `final` false until `CakeResolved`, then the result); a missing record makes it
 *          incomplete; a reused address's openings each read their own Cake; another kind, or a Cake not indexed, is
 *          a 404.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, type Address } from "@solana/kit";
import { SettleMode, SubjectSource, VoidReason, type RpcTransaction } from "@brot/sdk/read";

import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import * as K from "./cake-chain";
import { ADDR, closed, entry, finalized, noLive, opened, scripted, SOL, txOf } from "./fake-chain";

const [C, CAKE, A, B, C0] = [ADDR(2), ADDR(5), ADDR(6), ADDR(7), ADDR(4)];
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

/** The Cake's life to its resolution: born with the opening, baselines, two joins, measures, a stale void. */
const LIFE = {
  born: K.txWith("a", 10, [K.cakeCreated(CAKE, C), K.openedCake(C, CAKE)], [CAKE, C]),
  baselines: K.txWith(
    "b",
    11,
    [
      K.cakeRecorded(CAKE, C, 1n, 0, [
        { i: 0, value: 100n, time: K.OPENS + 5n },
        { i: 1, value: 200n, time: K.OPENS + 61n },
      ]),
    ],
    [CAKE, C],
  ),
  joins: txOf("c", 12, [entry(C, 1n, A, 0, SOL, [SOL, 0n]), entry(C, 2n, B, 1, SOL, [SOL, SOL])]),
  measures: K.txWith(
    "d",
    13,
    [
      K.cakeRecorded(CAKE, C, 2n, 1, [
        { i: 0, value: 110n, time: K.DEADLINE + 60n },
        { i: 1, value: 190n, time: K.DEADLINE + 3n, exponent: -6 },
      ]),
    ],
    [CAKE, C],
  ),
  resolved: K.txWith(
    "e",
    14,
    [K.cakeResolved(CAKE, C, 3n, 0, VoidReason.StaleFeed), K.resolvedCake(C, 3n, 3, { reason: VoidReason.StaleFeed })],
    [CAKE, C],
  ),
};

async function indexed(txs: RpcTransaction[], gaps: string[] = []) {
  const store = openStore(":memory:");
  const report = await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh();
  expect([report.gaps, report.unknown]).toEqual([gaps, 0]);
  return store;
}

const get = async (store: ReturnType<typeof openStore>, path: string) => {
  const response = handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" });
  return { status: response.status, body: (await response.json()) as Record<string, any> };
};

describe("the Cake's events in the indexer", () => {
  test("stored with no campaign and under their Cake; never in the campaign's seq, rows or activity", async () => {
    const store = await indexed(Object.values(LIFE));
    const cakes = store.db
      .query("SELECT name, campaign, subject, seq FROM events WHERE name LIKE 'Cake%' ORDER BY slot, inner_index")
      .all();
    expect(cakes).toEqual([
      { name: "CakeCreated", campaign: null, subject: CAKE, seq: 0 },
      { name: "CakeRecorded", campaign: null, subject: CAKE, seq: 1 },
      { name: "CakeRecorded", campaign: null, subject: CAKE, seq: 2 },
      { name: "CakeResolved", campaign: null, subject: CAKE, seq: 3 },
    ]);
    const row = store.db.query("SELECT kind, metric_account, last_seq, outcome FROM campaigns").get();
    expect(row).toEqual({ kind: "CakeAnswer", metric_account: CAKE, last_seq: 3, outcome: "Void" });
    const { body } = await get(store, `/api/v1/campaigns/${C}/activity`);
    expect(body.items.map((i: { seq: string }) => i.seq)).toEqual(["0", "1", "2", "3"]);
    expect(JSON.stringify(body)).not.toContain("Cake");
  });
});

describe("the Cake route", () => {
  test("before the resolution: the Cake's terms, each record with its marks, nothing final", async () => {
    const { status, body } = await get(
      await indexed([LIFE.born, LIFE.baselines, LIFE.joins]),
      `/api/v1/campaigns/${C}/cake`,
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({
      campaign: C,
      opening: 1,
      cake: CAKE,
      complete: true,
      format: "Duel",
      answer_count: 2,
    });
    expect(body).toMatchObject({ opens_at: String(K.OPENS), deadline_at: String(K.DEADLINE), result: null });
    expect(body.flags).toEqual({ house_demo: false, manipulable: false, ledger: false });
    expect(body.subjects.map((s: { key: string }) => s.key)).toEqual([hex(K.FEED_A), hex(K.FEED_B)]);
    expect(body.subjects[0]).toMatchObject({ source: "PythPrice", field: 0, measure: null });
    expect(body.subjects[0].baseline).toEqual({
      ...{ value: "100", slot: "100", time: String(K.OPENS + 5n), exponent: -8 },
      ...{ stale: false, exponent_changed: false, final: false },
    });
    expect(body.subjects[1].baseline).toMatchObject({ stale: true, final: false });
  });

  test("after it: every record final, the marks the void rests on, and the result with no winner", async () => {
    const { body } = await get(await indexed(Object.values(LIFE)), `/api/v1/campaigns/${C}/cake`);
    const [first, second] = body.subjects;
    expect(first.measure).toMatchObject({ value: "110", stale: false, exponent_changed: false, final: true });
    expect(second.measure).toMatchObject({ exponent: -6, stale: false, exponent_changed: true, final: true });
    expect(first.baseline.final).toBe(true);
    expect(body.result).toEqual({
      ...{ state: "Void", winners: [], void_reason: "StaleFeed" },
      ...{ resolved_at: String(K.DEADLINE + 120n), resolved_slot: "900" },
    });
    expect(body.released).toBe(false);
  });

  test("a YES names answer 0 and a NO answer 1; a stake pool's late record is never stale", async () => {
    const POOL = ADDR(9);
    const key = new Uint8Array(getAddressEncoder().encode(POOL as Address));
    const born = K.cakeCreated(CAKE, C, { subjects: [{ source: SubjectSource.StakePoolYield, key }], flags: 4 });
    for (const [bits, winners] of [
      [1, [0]],
      [2, [1]],
    ] as const) {
      const late = { i: 0, value: 7n, time: K.DEADLINE + 5_000n, exponent: 0 };
      const store = await indexed([
        K.txWith("a", 10, [born, K.openedCake(C, CAKE)], [CAKE, C]),
        K.txWith("b", 11, [K.cakeRecorded(CAKE, C, 1n, 0, [{ ...late, time: K.OPENS + 9_000n }])], [CAKE, C]),
        K.txWith("c", 12, [K.cakeRecorded(CAKE, C, 2n, 1, [late]), K.cakeResolved(CAKE, C, 3n, bits)], [CAKE, C]),
      ]);
      const { body } = await get(store, `/api/v1/campaigns/${C}/cake`);
      expect([body.result.state, body.result.winners, body.result.void_reason]).toEqual(["Resolved", winners, null]);
      expect(body.subjects[0]).toMatchObject({ source: "StakePoolYield", key: POOL });
      expect([body.subjects[0].baseline.stale, body.subjects[0].measure.stale]).toEqual([false, false]);
      expect(body.flags).toEqual({ house_demo: false, manipulable: true, ledger: false });
    }
  });

  test("a record the file misses makes the Cake incomplete", async () => {
    // Since the fix round (coordinator L7) the Cake's hole is a gap the ingest lists again.
    const store = await indexed([LIFE.born, LIFE.joins, LIFE.measures], [CAKE]);
    const { body } = await get(store, `/api/v1/campaigns/${C}/cake`);
    expect([body.complete, body.subjects[0].baseline, body.subjects[0].measure.value]).toEqual([false, null, "110"]);
    expect(body.subjects[1].measure.exponent_changed).toBe(false); // no baseline to compare with
  });

  test("a reused address: each opening reads its own Cake, the first one released", async () => {
    const first = [
      K.txWith("a", 10, [K.cakeCreated(CAKE, C), K.openedCake(C, CAKE)], [CAKE, C]),
      K.txWith("b", 11, [K.cakeResolved(CAKE, C, 1n, 1), K.resolvedCake(C, 1n, 1)], [CAKE, C]),
      txOf("c", 12, [finalized(C, 2n, SettleMode.Refund), closed(C, 3n)]),
      K.txWith("d", 13, [K.cakeReleased(CAKE)], [CAKE]),
    ];
    const second = K.txWith("e", 20, [K.cakeCreated(CAKE, C, { format: 0 }), K.openedCake(C, CAKE)], [CAKE, C]);
    const store = await indexed([...first, second]);
    const old = (await get(store, `/api/v1/campaigns/${C}/cake?opening=1`)).body;
    const now = (await get(store, `/api/v1/campaigns/${C}/cake`)).body;
    expect([old.opening, old.format, old.released, old.result.winners, old.complete]).toEqual([
      1,
      "Duel",
      true,
      [0],
      true,
    ]);
    expect([now.opening, now.format, now.released, now.result, now.complete]).toEqual([
      2,
      "OverUnder",
      false,
      null,
      true,
    ]);
  });

  test("another kind, a Cake not indexed, an unknown address and a bad parameter are refused", async () => {
    const store = await indexed([txOf("a", 10, [opened(C0)]), K.txWith("b", 11, [K.openedCake(C, CAKE)], [CAKE, C])]);
    expect((await get(store, `/api/v1/campaigns/${C0}/cake`)).status).toBe(404);
    expect((await get(store, `/api/v1/campaigns/${C}/cake`)).body.error.message).toContain("not indexed");
    expect((await get(store, `/api/v1/campaigns/${A}/cake`)).status).toBe(404);
    expect((await get(store, `/api/v1/campaigns/${C}/cake?limit=1`)).status).toBe(400);
  });
});
