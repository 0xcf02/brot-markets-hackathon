/**
 * Purpose: the day's wiring, on a counting transport and no chain (Sprint 54, lane qs, the day's stage 1; design v2 R1 and the red team's change 1):
 *          six clients over ONE transport; each request is counted in its lane BEFORE it leaves, the same request in Sprint 53's call budget (which
 *          still gates until stage 2) and the minute line's counter, so the budget's count equals the sum of the six lanes; a call sent through another
 *          lane's client is counted in THAT lane; `onLane` swaps a landing's client and leaves one without lanes alone; the day file is written at boot,
 *          before the first call.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";
import { createRpcCalls } from "@brot/sdk/read";

import { createCallBudget } from "../src/call-budget";
import { LANES } from "../src/call-day";
import { dayConfigFromEnv } from "../src/day-config";
import { onLane, startDay } from "../src/day-wire";

function rig(env: Record<string, string> = { KEEPER_DAY_CALLS: "13600" }, io?: Parameters<typeof startDay>[0]["io"]) {
  const log: { method: string; usedAtLeaving: number }[] = [];
  const minute = createRpcCalls();
  const budget = createCallBudget({ limit: 13_600, inner: minute, nowMs: () => 1_000_000 });
  // eslint-disable-next-line prefer-const
  let wired: ReturnType<typeof startDay>;
  const transport = (async ({ payload }: { payload: unknown }) => {
    const { method, id } = payload as { method: string; id: number };
    log.push({ method, usedAtLeaving: wired.day.used() });
    return { jsonrpc: "2.0", id, result: method === "getBalance" ? { context: { slot: 1 }, value: 5 } : null };
  }) as never;
  wired = startDay({ config: dayConfigFromEnv(env), transport, cluster: "devnet", cycleMs: 15_000, batchMax: 10, also: budget, nowMs: () => 1_000_000, io });
  return { wired, log, budget, minute };
}

describe("six clients over one transport", () => {
  test("a request through a lane's client is counted in that lane, once, before it leaves", async () => {
    const { wired, log } = rig();
    for (const lane of LANES) await wired.lanes[lane].getBalance("11111111111111111111111111111111" as never).send();
    expect(wired.day.lanes()).toEqual({ F: 1, W: 1, N: 1, D: 1, P: 1, Q: 1 });
    expect(log.map((l) => l.usedAtLeaving)).toEqual([1, 2, 3, 4, 5, 6]); // counted when the request left, not after the answer
    expect(wired.rpc).toBe(wired.lanes.F);
  });
  test("a Q call sent through another lane's client is counted in THAT lane, not in Q", async () => {
    const { wired } = rig();
    await wired.lanes.W.getBalance("11111111111111111111111111111111" as never).send();
    expect([wired.day.lanes().W, wired.day.lanes().Q]).toEqual([1, 0]);
  });
  test("change 1: the budget (Sprint 53's gate) and the minute line count what the six lanes count, to the call", async () => {
    const { wired, budget, minute } = rig();
    for (let i = 0; i < 60; i++) await wired.lanes[LANES[i % 6]!].getBalance("11111111111111111111111111111111" as never).send();
    const laneSum = Object.values(wired.day.lanes()).reduce((a, b) => a + b, 0);
    expect([laneSum, wired.day.used(), budget.used(1_000_000)]).toEqual([60, 60, 60]);
    expect(minute.take()).toEqual({ getBalance: 60 });
  });
});

describe("`onLane` and the boot", () => {
  test("a landing with lanes gets its lane's client; one without is returned as it is", () => {
    const { wired } = rig();
    const landing = { rpc: wired.lanes.F, lanes: wired.lanes, batchMax: 10 };
    expect(onLane(landing, "Q").rpc).toBe(wired.lanes.Q);
    expect(onLane(onLane(landing, "W"), "D").rpc).toBe(wired.lanes.D); // from any lane to any lane
    const bare = { rpc: wired.lanes.F, batchMax: 10 };
    expect(onLane(bare, "Q")).toBe(bare);
  });
  test("the day file is written at boot, before any call is made over the clients", async () => {
    const written: string[] = [];
    const io = { read: () => null, write: (_p: string, text: string) => void written.push(text) };
    const { wired, log } = rig({ KEEPER_DAY_CALLS: "13600", KEEPER_DAY_STATE: "/x/day" }, io);
    expect([written.length, log.length]).toEqual([1, 0]);
    expect(JSON.parse(written[0]!)).toMatchObject({ used: 0, bootAtMs: 1_000_000, cleanStop: false });
    expect(wired.day.status().words).toEqual(["state_lost"]); // a first install: no file to restore
    wired.stop();
    expect(JSON.parse(written[1]!).cleanStop).toBe(true);
  });
});
