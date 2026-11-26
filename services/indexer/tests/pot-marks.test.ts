/**
 * Purpose: a record's two marks say only what the indexer can tell (Sprint 50, lane qs, the fix round: red team L5, diff
 *          audit L7): `stale` is `null` when the subject's source is not known (the kept opening did not verify) and a
 *          boolean when it is; `exponent_changed` is `null` for a measure with no baseline (a level question's), false
 *          for a baseline and a boolean for a measure beside its baseline. No cluster. Fails at 295de9d2, which served
 *          `false` where it could not tell.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { expect, test } from "bun:test";

import { get, indexed } from "./cake-born";
import * as P from "./pot-chain";
import { CAKE, life } from "./pot-life";

const rec = (i: number, time: bigint, exponent = -8) => ({ i, value: 1_000n, time, slot: 100n, exponent });

test("with its opening verified a price's marks are booleans; unverified, `stale` is null", async () => {
  const known = (await get(await indexed(life("resolved")), `/api/v1/pots/${P.POT}`)).records[0];
  expect([known.baseline.stale, known.baseline.exponent_changed, known.measure.exponent_changed]).toEqual([
    false,
    false,
    false,
  ]);
  const txs = life("resolved");
  txs[0] = P.opening(P.askF4, CAKE, { kept: false });
  const unknown = (await get(await indexed(txs), `/api/v1/pots/${P.POT}`)).records[0];
  expect([unknown.baseline.stale, unknown.measure.stale]).toEqual([null, null]);
});

test("a measure with no baseline (a level question) cannot say whether its exponent changed", async () => {
  const txs = [
    P.opening(P.askF5, CAKE),
    P.landed("b", 11, [P.recorded(CAKE, 1n, 1, [rec(0, P.DEADLINE)])], [P.POT, CAKE]),
  ];
  const level = (await get(await indexed(txs), `/api/v1/pots/${P.POT}`)).records[0];
  expect([level.baseline, level.measure.exponent_changed, level.measure.stale]).toEqual([null, null, false]);
});

test("a measure beside its baseline in another exponent is changed", async () => {
  const txs = [
    P.opening(P.askF4, CAKE),
    P.landed("b", 11, [P.recorded(CAKE, 1n, 0, [rec(0, P.OPENS), rec(1, P.OPENS), rec(2, P.OPENS)])], [P.POT, CAKE]),
    P.landed(
      "c",
      12,
      [P.recorded(CAKE, 2n, 1, [rec(0, P.DEADLINE, -6), rec(1, P.DEADLINE), rec(2, P.DEADLINE)])],
      [P.POT, CAKE],
    ),
  ];
  const [r0, r1] = (await get(await indexed(txs), `/api/v1/pots/${P.POT}`)).records;
  expect([r0.measure.exponent_changed, r1.measure.exponent_changed]).toEqual([true, false]);
});
