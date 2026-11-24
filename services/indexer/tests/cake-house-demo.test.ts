/**
 * Purpose: house demonstrations in the indexer (QUESTION-FORMATS-SPEC 1.0.3 section 7.9, Q-14 [FD 2026-11-16]: "no
 *          Crumbs, no ranking, no My wins"; Sprint 47, lane qs), on the indexer's fake chain with no cluster: two kind 19
 *          campaigns played the same way, one on a Cake flagged as a house demonstration and one not; the demonstration
 *          gives no Crumbs inputs, no point and no entry in the points table, and its winner's settlement is no shared
 *          win, while the other campaign's are as before; the filter keeps a reused address's later opening and its
 *          number; and kind 19's late arm (a YES whose Cake gave a crossing time, never at zero).
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { decodeTransactionEvents, pointsTable, SettleMode, type RpcTransaction } from "@brot/sdk/read";

import { handle } from "../src/api/routes";
import { withoutHouseDemos } from "../src/cake-events";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import * as K from "./cake-chain";
import { ADDR, closed, noLive, scripted, SIG, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const [DEMO, PLAIN, A, B] = [ADDR(2), ADDR(3), ADDR(6), ADDR(7)];
const [DEMO_CAKE, PLAIN_CAKE] = [ADDR(4), ADDR(5)];
const USD = 1_000_000n;

/**
 * A kind 19 campaign: A on YES 2 SOL, B on NO 1 SOL, YES wins, split, both settled, closed. Its six transactions are
 * named by the six letters of `n` (a signature is its name's first letter): the settlement is the fifth.
 */
function played(n: string, campaign: string, cake: string, flags: number, slot: number): RpcTransaction[] {
  const none = { winning: 0n, losing: 0n, fee: 0n, distributable: 0n };
  return [
    K.txWith(n[0]!, slot, [K.cakeCreated(cake, campaign, { flags }), K.openedCake(campaign, cake)], [cake, campaign]),
    txOf(n[1]!, slot + 1, [
      V.join(campaign, 1n, A, 0, 2n * SOL, [2n * SOL, 0n], { usd: 2n * USD }),
      V.join(campaign, 2n, B, 1, SOL, [2n * SOL, SOL], { usd: USD }),
    ]),
    K.txWith(n[2]!, slot + 2, [K.cakeResolved(cake, campaign, 1n, 1), K.resolvedCake(campaign, 3n, 1)], [cake]),
    txOf(n[3]!, slot + 3, [V.finalizedV5(campaign, 4n, SettleMode.Split, none)]),
    txOf(n[4]!, slot + 4, [
      V.entrySettled(campaign, 5n, A, 3n * SOL - SOL / 10n, SettleMode.Split),
      V.entrySettled(campaign, 6n, B, 0n, SettleMode.Split),
    ]),
    txOf(n[5]!, slot + 5, [closed(campaign, 7n)]),
  ];
}

const CHAIN = [...played("abcdef", DEMO, DEMO_CAKE, 1, 10), ...played("ghijkl", PLAIN, PLAIN_CAKE, 0, 20)];

async function indexed(txs: RpcTransaction[] = CHAIN) {
  const store = openStore(":memory:");
  expect((await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh()).gaps).toEqual([]);
  return store;
}

const status = (store: ReturnType<typeof openStore>, path: string) =>
  handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).status;

describe("a house demonstration", () => {
  test("earns no Crumbs: no input row for its loser, the other campaign's as before", async () => {
    const rows = (await indexed()).db.query("SELECT campaign, baker, losing_lamports FROM crumbs_inputs").all();
    expect(rows).toEqual([{ campaign: PLAIN, baker: B, losing_lamports: String(SOL) }]);
  });

  test("enters no ranking: no point and no entry in the points table; the other campaign scores", async () => {
    const points = (await indexed()).db.query("SELECT wallet, points, entered, decided FROM points ORDER BY wallet");
    expect(points.all()).toEqual([
      { wallet: A, points: 1, entered: 1, decided: 1 },
      { wallet: B, points: 0, entered: 1, decided: 1 },
    ]);
  });

  test("is no shared win: its winner's settlement is a 404, the other campaign's a 200", async () => {
    const store = await indexed();
    const win = (name: string) => status(store, `/api/v1/wins/${SIG(name)}.0.0`);
    expect([win("e"), win("k")]).toEqual([404, 200]);
  });

  test("its opening still counts: a reused address's next opening keeps its number and scores", () => {
    const later = played("mnopqr", DEMO, DEMO_CAKE, 0, 40).flatMap((tx) => decodeTransactionEvents(tx));
    const events = [...CHAIN.slice(0, 6).flatMap((tx) => decodeTransactionEvents(tx)), ...later];
    const kept = withoutHouseDemos(events);
    expect(kept.filter((e) => e.name === "CampaignOpened").length).toBe(2);
    expect(kept.filter((e) => e.name === "EntryAdded").length).toBe(2);
    expect(pointsTable(kept, new Map()).map((r) => [r.wallet, r.points, r.entered])).toEqual([
      [A, 1, 1],
      [B, 0, 1],
    ]);
    expect(pointsTable(events, new Map()).find((r) => r.wallet === A)?.entered).toBe(2);
  });
});

describe("kind 19's late arm", () => {
  /** A joins at slot 11 (block time 1_800_000_011): late from a crossing at or before it, never at zero. */
  const late = async (publishTime: bigint, outcome: 1 | 2) => {
    const store = await indexed([
      K.txWith("a", 10, [K.cakeCreated(PLAIN_CAKE, PLAIN), K.openedCake(PLAIN, PLAIN_CAKE)], [PLAIN_CAKE, PLAIN]),
      txOf("b", 11, [V.join(PLAIN, 1n, A, 0, SOL, [SOL, 0n])]),
      txOf("c", 12, [K.resolvedCake(PLAIN, 2n, outcome, { publishTime })]),
    ]);
    return (store.db.query("SELECT late FROM entries").get() as { late: number | null }).late;
  };

  test("a YES whose Cake gave a crossing time: joins at or after it are late; zero means no event", async () => {
    expect(await late(1_800_000_011n, 1)).toBe(1);
    expect(await late(1_800_000_012n, 1)).toBe(0);
    expect(await late(0n, 1)).toBe(0);
    expect(await late(1_800_000_011n, 2)).toBe(0);
  });
});
