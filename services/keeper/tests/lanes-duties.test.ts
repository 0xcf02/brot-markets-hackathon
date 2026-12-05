/**
 * Purpose: the Clock duty and the F9 crossing walked with the day's lanes (Sprint 55, lane qs; the differential's M4: neither was reached by any
 *          pinned day, so their lane wiring rested on reading). The Clock duty (kind 9 on a slot, LiteSVM and the program's binary) is armed as
 *          main.ts arms it (`clockDutiesOn`, src/clock-wire.ts) over the six lane clients: its Clock read, its simulation and its send ride W and
 *          nothing else is touched; the crossing's record (a fake program, the crossing kit's simulated cluster) rides W whatever its kind says, its
 *          simulation and its send the same (Sprint 54's fix round: the caller's lane wins in `landSteps`). A mis-routed lane would fail both.
 *          Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  55 (lane qs; the differential's M4)
 */
import { describe, expect, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import { readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { CLOCK_SYSVAR, clockAt, E0, opened, questionsWorld, S0 } from "../../../tests/brot/questions-clock-kit";
import { fundedWallet, now } from "../../../tests/brot/setup";
import { readChainView } from "../src/chain";
import { clockDutiesOn } from "../src/clock-wire";
import { startDay } from "../src/day-wire";
import type { LandingContext } from "../src/landing";
import { onLane } from "../src/day-wire";
import { ACTUAL_MS, deadlineIn, slotAt, T0 } from "./kit/clock-sim";
import { harness, when } from "./kit/crossing-kit";
import { chainRpc } from "./kit/litesvm-rpc";

type Tap = [string, string][];
const lanesOf = (t: Tap) => [...new Set(t.map(([lane]) => lane))].sort();

describe("the Clock duty rides lane W: its read, its simulation and its send", () => {
  test("kind 9 decided at the planning read lands through the duty; every call it made went through W", async () => {
    const w = await questionsWorld();
    const D = now(w.client) + 7n * P.DAY;
    const N = S0 + 2_000_000n;
    const o = await opened(w, { kind: P.ReaderKind.ClockAtLeast, metric: CLOCK_SYSVAR, target: N, deadlineAt: D });
    const payer = await fundedWallet(w, 10n);
    const chain = chainRpc(w);
    const tap: Tap = [];
    const wired = startDay({
      ...{ config: { allowance: 13_600, statePath: null, warnings: [] }, transport: chain.transport as never },
      ...{ cluster: "local", cycleMs: 15_000, batchMax: 10, tap: (lane, method) => void tap.push([lane, method]) },
    });
    const landing: LandingContext = {
      ...{ rpc: wired.rpc, payer, fees: { floor: 0n, ceiling: 1_000_000n, maxLamports: 1_000_000n }, batchMax: 10 },
      ...{ timing: { rebroadcastMs: 0, maxWaitMs: 5_000 }, dryRun: false, lanes: wired.lanes },
    };
    const duties = clockDutiesOn({ landing, rpc: wired.rpc, dryRun: () => false, pace: async () => ACTUAL_MS, log: () => {} });
    const c = w.client.svm.getClock();
    clockAt(w, { slot: N, epoch: E0, unix: D - 100n }); // the slot is reached before the deadline: a YES, decided now
    void c;
    const view = await readChainView(chain.rpc, payer.address);
    const open = view.campaigns.find((x) => x.address === o.campaign)!;
    const before = tap.length;
    expect(await duties.plan([open], view.chain, Date.now())).toBe(1);
    for (let i = 0; i < 200 && readCampaign(w, o.campaign).status === Status.Open; i++) await new Promise((r) => setTimeout(r, 25));
    duties.stop();
    expect(readCampaign(w, o.campaign)).toMatchObject({ status: Status.InReview, outcome: P.Outcome.Yes });
    const mine = tap.slice(before);
    expect(mine.map(([, m]) => m)).toContain("sendTransaction");
    expect(lanesOf(mine)).toEqual(["W"]); // the Clock read, the simulation, the blockhash, the send: W and nothing else
  }, 60_000);
});

describe("the F9 crossing's record rides lane W", () => {
  test("a due crossing: its simulation and its send go through W, none through D", async () => {
    const h = await harness(ACTUAL_MS);
    const tap: Tap = [];
    const real = h.landing.rpc as unknown as Record<string, (...a: unknown[]) => unknown>;
    const lane = (name: string) =>
      new Proxy(real, {
        get: (t, k) => (typeof t[k as string] === "function" ? (...a: unknown[]) => (tap.push([name, String(k)]), t[k as string]!(...a)) : t[k as string]),
      });
    const lanes = Object.fromEntries(["F", "W", "N", "D", "P", "Q"].map((l) => [l, lane(l)])) as never;
    const landing: LandingContext = { ...h.landing, rpc: (lanes as { F: never }).F, lanes };
    const D = deadlineIn(600);
    const N = slotAt(D, -590); // the cluster's slot reaches it 10 s after its start
    h.aim({ slot: N, epoch: null });
    expect(await h.crossings.plan(h.view(when({ field: 0, n: N, d: D })), onLane(landing, "W"), h.c.now())).toBe(1);
    await h.c.runUntil(T0 + 240_000);
    expect(h.sentAt.length).toBe(1);
    const methods = tap.map(([, m]) => m);
    expect(methods).toContain("simulateTransaction");
    expect(methods).toContain("sendTransaction");
    expect(lanesOf(tap)).toEqual(["W"]);
  }, 60_000);
});
