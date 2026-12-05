/**
 * Purpose: a campaign RESOLVED and SETTLED to its close, walked with the day's lane clients (Sprint 55, lane qs; the keeper's day, stage 1; the
 *          differential's M4: the sixteen pinned days reached no settlement, so its lane wiring was proven by reading only). A price-touch campaign
 *          with three bakers is resolved by `tryResolve` and settled (tally, finalization, payouts, close, sweep) through `runCycle` in two worlds,
 *          one with the six lane clients (`startDay`) and one without: the RPC methods are the SAME, call by call (the lanes change no call), the
 *          lanes' own counts are PINNED, the resolution's send rides W, the tally and the finalization D, and the payments, the close and the sweep P.
 *          Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  55 (lane qs; the differential's M4)
 */
import { describe, expect, test } from "bun:test";
import { Side, Status } from "@brot/sdk/read";

import { openedCampaign } from "../../../tests/brot/flows";
import { runCycle } from "../src/cycle";
import { startDay } from "../src/day-wire";
import { bake, keeperContext, keeperWorld, readCampaignOf, setClockTo, touchBtc } from "./kit/settle-world";

const SOL = 1_000_000_000n;
type Tap = [string, string][];

async function scenario(withLanes: boolean) {
  const kw = await keeperWorld();
  const tap: Tap = [];
  const base = keeperContext(kw);
  const wired = withLanes
    ? startDay({
        ...{ config: { allowance: 13_600, statePath: null, warnings: [] }, transport: kw.chain.transport as never },
        ...{ cluster: "local", cycleMs: 15_000, batchMax: 10, tap: (lane, method) => void tap.push([lane, method]) },
      })
    : null;
  const ctx = wired ? ({ ...base, landing: { ...base.landing, rpc: wired.rpc, lanes: wired.lanes }, day: wired } as never) : base;
  const { campaign } = await openedCampaign(kw, kw.creator);
  await bake(kw, campaign, [[Side.Yes, 2n * SOL], [Side.Yes, SOL], [Side.No, 3n * SOL]]);
  touchBtc(kw);
  const mark = kw.chain.calls.length;
  const first = await runCycle(ctx, false);
  const resolved = readCampaignOf(kw, campaign);
  expect(resolved.status).toBe(Status.InReview);
  expect(first.counts.resolved).toBe(1);
  setClockTo(kw, resolved.reviewEndsAt + 1n);
  for (let i = 0; i < 4 && kw.client.svm.getAccount(campaign).exists; i++) await runCycle(ctx, false);
  expect(kw.client.svm.getAccount(campaign).exists).toBe(false); // settled to the close
  return { calls: kw.chain.calls.slice(mark), tap };
}

const count = (t: Tap) => t.reduce<Record<string, number>>((m, [l]) => ((m[l] = (m[l] ?? 0) + 1), m), {});
/** The lane of each `sendTransaction`, in order. */
const sendLanes = (t: Tap) => t.filter(([, m]) => m === "sendTransaction").map(([l]) => l);

describe("a settled campaign, walked with lanes", () => {
  test("the lanes change no call; the resolution rides W, the tally and the finalization D, the payments, the close and the sweep P", async () => {
    const plain = await scenario(false);
    const lanes = await scenario(true);
    expect(lanes.calls).toEqual(plain.calls); // the same methods in the same order, call by call
    expect(lanes.tap.length).toBe(plain.calls.length); // and every call went through a lane client
    expect(count(lanes.tap)).toEqual({ F: 8, W: 4, D: 13, P: 24 }); // counted at this head: no N or Q call, every call in a lane
    // The resolution (W), the tally and the finalization (D), then two payments, the close and the sweep (P): the order the cycles make them in.
    expect(sendLanes(lanes.tap)).toEqual(["W", "D", "D", "P", "P", "P", "P"]);
  }, 300_000);
});
