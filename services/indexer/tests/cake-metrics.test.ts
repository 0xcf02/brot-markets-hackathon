/**
 * Purpose: Sprint 47's fix round in the indexer and the read API (coordinator M5, L6 and L7; red team L4)
 *          [ORCH 2026-11-24, decision 25]: a house demonstration leaves the KPIs and the team's metrics (the same
 *          figures as a file that never held it), through the metric views; a Cake whose `CakeCreated` is not in its
 *          opening's slot, or names another owner, is never that opening's Cake (the route answers 404); a hole in a
 *          Cake's own events is a gap the ingest lists again; the leaderboard names demonstrations only once kind 19 is on.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { SettleMode, type RpcTransaction } from "@brot/sdk/read";

import { ruleOf } from "../../api/src/leaderboard";
import { computeAdminMetrics } from "../src/admin/routes";
import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";
import { gapIn } from "../src/gaps";
import { createIngest } from "../src/ingest";
import { computeKpis } from "../src/kpis";
import { refreshMetricViews } from "../src/metric-views";
import * as K from "./cake-chain";
import { ADDR, closed, noLive, scripted, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const [DEMO, PLAIN, A, B] = [ADDR(2), ADDR(3), ADDR(6), ADDR(7)];
const [DEMO_CAKE, PLAIN_CAKE] = [ADDR(4), ADDR(5)];
const USD = 1_000_000n;
const NOW = 1_900_000_000;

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

async function indexed(txs: RpcTransaction[]) {
  const store = openStore(":memory:");
  await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh();
  return store;
}

describe("house demonstrations leave every metric (section 7.9, rule 6)", () => {
  test("the KPIs and the team's metrics equal a file that never held the demonstration", async () => {
    const both = await indexed([
      ...played("abcdef", DEMO, DEMO_CAKE, 1, 10),
      ...played("ghijkl", PLAIN, PLAIN_CAKE, 0, 20),
    ]);
    const plainOnly = await indexed(played("ghijkl", PLAIN, PLAIN_CAKE, 0, 20));
    expect(refreshMetricViews(both)).toBe(1);
    const count = (s: typeof both, t: string) =>
      (s.db.query(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    expect([count(both, "main.entries"), count(both, "temp.metric_entries")]).toEqual([4, 2]);
    expect(computeKpis(both, [], NOW)).toEqual(computeKpis(plainOnly, [], NOW));
    const pick = (m: ReturnType<typeof computeAdminMetrics>) => ({
      volume: m.volume,
      wallets: m.wallets,
      series: m.series,
    });
    expect(pick(computeAdminMetrics(both, NOW))).toEqual(pick(computeAdminMetrics(plainOnly, NOW)));
  });
});

describe("the Cake of an opening", () => {
  test("a CakeCreated outside the opening's slot, or naming another owner, is not the opening's Cake", async () => {
    const apart = await indexed([
      K.txWith("m", 30, [K.cakeCreated(PLAIN_CAKE, PLAIN)], [PLAIN_CAKE]),
      K.txWith("n", 31, [K.openedCake(PLAIN, PLAIN_CAKE)], [PLAIN]),
    ]);
    const other = await indexed([
      K.txWith("o", 40, [K.cakeCreated(PLAIN_CAKE, DEMO), K.openedCake(PLAIN, PLAIN_CAKE)], [PLAIN_CAKE, PLAIN]),
    ]);
    const route = (s: typeof apart) =>
      handle(s, new Request(`http://127.0.0.1:4201/api/v1/campaigns/${PLAIN}/cake?opening=1`), { corsOrigin: "*" })
        .status;
    expect([route(apart), route(other)]).toEqual([404, 404]);
  });

  test("a hole in a Cake's own events is a gap the ingest lists again", async () => {
    const holed = await indexed([
      K.txWith("p", 50, [K.cakeCreated(PLAIN_CAKE, PLAIN), K.openedCake(PLAIN, PLAIN_CAKE)], [PLAIN_CAKE, PLAIN]),
      K.txWith("q", 52, [K.cakeResolved(PLAIN_CAKE, PLAIN, 2n, 1)], [PLAIN_CAKE]),
    ]);
    expect(gapIn(holed, PLAIN_CAKE)).toBe(true);
    const whole = await indexed([
      K.txWith("r", 60, [K.cakeCreated(PLAIN_CAKE, PLAIN), K.openedCake(PLAIN, PLAIN_CAKE)], [PLAIN_CAKE, PLAIN]),
      K.txWith("s", 62, [K.cakeResolved(PLAIN_CAKE, PLAIN, 1n, 1)], [PLAIN_CAKE]),
    ]);
    expect(gapIn(whole, PLAIN_CAKE)).toBe(false);
  });
});

test("the leaderboard names house demonstrations only once kind 19 is on (coordinator L6)", () => {
  expect(ruleOf(false)).not.toContain("house demonstrations");
  expect(ruleOf(true)).toContain("house demonstrations never count");
});
