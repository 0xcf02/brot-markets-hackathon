/**
 * Purpose: the first fix round of Sprint 54's keeper day (lane qs, stage 1), item 3 (the red team's M1, the coordinator's S4): a Clock crossing rides
 *          lane W whole. `landSteps` takes an optional lane that WINS over the kind's, the crossing passes W for its record and its "none reached"
 *          resolution (before, `cakeRecord` was re-laned to D by its kind whatever landing the caller gave: proof P1, `{"D":2}` and nothing in W), and
 *          `cakeSetup` takes lane W's client for the crossing's Clock read and the stage-1 re-read's proof reads (before, the F client: lanes 6 and 7 of
 *          the differential). Only the lane of each call changes: the same calls in the same order, so no pinned day's total can move.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, fix round)
 */
import { describe, expect, test } from "bun:test";
import { address, createNoopSigner } from "@solana/kit";

import { cakeSetup } from "../src/cake-setup";
import { landSteps } from "../src/cake-land";
import type { Lane } from "../src/call-day";
import { onLane, startDay } from "../src/day-wire";
import { T0 } from "./kit/clock-sim";
import { POT, when } from "./kit/crossing-kit";

/** A transport that answers a blockhash and a failing simulation, and refuses everything else: enough to count lanes. */
const transport = (async ({ payload }: { payload: { method: string; id: number } }) => {
  if (payload.method === "getLatestBlockhash")
    return { jsonrpc: "2.0", id: payload.id, result: { context: { slot: 1 }, value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 10 } } };
  if (payload.method === "simulateTransaction")
    return { jsonrpc: "2.0", id: payload.id, result: { context: { slot: 1 }, value: { err: "AccountNotFound", logs: [], unitsConsumed: 0, innerInstructions: [] } } };
  throw new Error(`no answer for ${payload.method}`);
}) as never;
const rig = () => {
  const heard: [Lane, string][] = [];
  const wired = startDay({ config: { allowance: 13_600, statePath: null, warnings: [] }, transport, cluster: "devnet", cycleMs: 15_000, batchMax: 10, tap: (l, m) => heard.push([l, m]) });
  const payer = createNoopSigner(address("4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T"));
  const landing = { rpc: wired.lanes.F, lanes: wired.lanes, payer, fees: { floor: 0n, ceiling: 1n, maxLamports: 1n }, batchMax: 10, dryRun: false };
  return { wired, landing, heard };
};
const ix = { programAddress: address("11111111111111111111111111111111"), accounts: [], data: new Uint8Array([0]) } as never;

describe("`landSteps`: a caller's lane wins over the kind's", () => {
  test("proof P1: a crossing's record handed the W landing and asking W is counted in W, nothing in D", async () => {
    const { wired, landing } = rig();
    await landSteps(onLane(landing, "W") as never, "cakeRecord", "crossing:test", [[ix]], "W");
    expect(wired.day.lanes()).toEqual({ F: 0, W: 2, N: 0, D: 0, P: 0, Q: 0 }); // the blockhash and the simulation
  });
  test("with no lane the kind decides as before: cakeRecord D, cakeResolve W, cakeRelease Q", async () => {
    const { wired, landing } = rig();
    await landSteps(landing as never, "cakeRecord", "k:1", [[ix]]);
    await landSteps(landing as never, "cakeResolve", "k:2", [[ix]]);
    await landSteps(landing as never, "cakeRelease", "k:3", [[ix]]);
    expect(wired.day.lanes()).toEqual({ F: 0, W: 2, N: 0, D: 2, P: 0, Q: 2 });
  });
});

describe("`cakeSetup`: the crossing's Clock read and the stage-1 re-read's proof reads ride W", () => {
  const setup = () => {
    const { wired, landing, heard } = rig();
    const cake = cakeSetup({
      ...{ rpc: wired.lanes.F, wRpc: wired.lanes.W, payer: landing.payer, alerter: { alert: () => true }, log: () => {} },
      ...{ landingFor: () => landing as never, off: false, cluster: "devnet", setup: { off: true } },
    });
    return { wired, landing, heard, cake };
  };
  test("a due crossing's Clock read is counted in W (the F client reads none of it)", async () => {
    const { heard, cake, landing } = setup();
    const chain = { slot: 100n, epoch: 0n, unixTimestamp: BigInt(T0 / 1_000) };
    const view = { chain, pots: [{ address: POT, pot: {}, cakeAt: POT, cake: when({ field: 0, n: 50n, d: BigInt(T0 / 1_000) + 300n }) }] } as never;
    await cake.crossings!.plan(view, onLane(landing, "W") as never, T0).catch(() => {});
    expect(heard.some(([l, m]) => l === "W" && m === "getAccountInfo")).toBe(true); // the Clock sysvar, on W
    expect(heard.some(([l, m]) => l === "F" && m === "getAccountInfo")).toBe(false);
  });
  test("the stage-1 re-read's read of the Cake is counted in W", async () => {
    const { heard, cake } = setup();
    await cake.cakeProofs(POT, false).catch(() => {});
    expect(heard).toEqual([["W", "getAccountInfo"]]);
  });
  test("without a W client (no day: the tests, the house opener) the one client reads, as before", async () => {
    const { heard, wired, landing } = rig();
    const cake = cakeSetup({ ...{ rpc: wired.lanes.F, payer: landing.payer, alerter: { alert: () => true }, log: () => {} }, ...{ landingFor: () => landing as never, off: false, cluster: "devnet", setup: { off: true } } });
    await cake.cakeProofs(POT, false).catch(() => {});
    expect(heard).toEqual([["F", "getAccountInfo"]]);
  });
});
