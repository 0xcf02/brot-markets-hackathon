/**
 * Purpose: the keeper's pace (src/pace.ts, RPC round 3):
 *          - a cycle that tried a resolution, has settlement work, re-reads contests, ran the pool task, holds a
 *            campaign of another kind, one past its deadline, or a contested or settling one, keeps the old cadence;
 *          - otherwise the next cycle waits for a price write or the next turn on the clock (a deadline + 60 s, a review
 *            end), at most KEEPER_IDLE_MS, never under the cycle;
 *          - the wait ends early on a poke, never before its floor, and a poke made before it is kept for it;
 *          - KEEPER_PACE: off by default, on for the primary only, its longest wait never under the cycle;
 *          - POST /wake pokes, only when the pace is on; nothing else does;
 *          - in a cycle on the program's binary: an open price campaign that does not touch is quiet, with its
 *            deadline + 60 s as the next turn; its touch is an attempt, which keeps the cadence.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (RPC round 3, 2026-11-23). The cycle test needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import { ReaderKind, Status } from "@brot/sdk/read";

import { openedCampaign } from "../../../tests/brot/flows";
import { now } from "../../../tests/brot/setup";
import { loadConfig } from "../src/config";
import { runCycle, type CycleReport } from "../src/cycle";
import { startHealth, WAKE_PATH, type KeeperState } from "../src/health";
import { createPokeWait, NO_AFTER_DEADLINE_SECS, paceOf, waitMs } from "../src/pace";
import { keeperContext, keeperWorld, readCampaignOf, touchBtc } from "./kit/settle-world";

const NOW = 1_800_000_000n;
type Shape = { status: Status; kind?: ReaderKind; deadlineAt?: bigint; reviewEndsAt?: bigint };
const viewOf = (...campaigns: Shape[]) =>
  ({
    chain: { slot: 1n, epoch: 0n, unixTimestamp: NOW },
    campaigns: campaigns.map((c, i) => ({
      address: `c${i}`,
      campaign: { kind: ReaderKind.PriceTouch, deadlineAt: NOW + 3_600n, reviewEndsAt: 0n, ...c },
    })),
  }) as unknown as Parameters<typeof paceOf>[0];
const QUIET = {
  counts: { resolved: 0, wouldResolve: 0, notYet: 0, refused: 0, failed: 0 },
  settle: { enabled: true, pending: { tally: 0, finalize: 0 }, landed: 0, wouldSend: 0, refused: 0, failed: 0 },
  contest: null,
  pool: { landed: 0, failed: 0 },
} as unknown as Pick<CycleReport, "counts" | "settle" | "contest" | "pool">;
const open = (o: Partial<Shape> = {}): Shape => ({ status: Status.Open, ...o });

describe("the keeper's pace", () => {
  test("quiet price campaigns wait for their next turn; any work, kind or state keeps the cadence", () => {
    expect(paceOf(viewOf(open(), open({ deadlineAt: NOW + 100n })), QUIET)).toEqual({
      hot: null,
      dueInSecs: 100 + Number(NO_AFTER_DEADLINE_SECS),
    });
    const review = { status: Status.InReview, reviewEndsAt: NOW + 30n };
    expect(paceOf(viewOf(open(), review), QUIET).dueInSecs).toBe(30);
    expect(paceOf(viewOf(), QUIET)).toEqual({ hot: null, dueInSecs: null });
    const cases: [string, ReturnType<typeof viewOf>, object][] = [
      ["attempt", viewOf(open()), { counts: { ...QUIET.counts, refused: 1 } }],
      ["attempt", viewOf(open()), { counts: { ...QUIET.counts, failed: 1 } }],
      ["settlement", viewOf(open()), { settle: { ...QUIET.settle, pending: { tally: 0, finalize: 1 } } }],
      ["settlement", viewOf(open()), { settle: { ...QUIET.settle, landed: 1 } }],
      ["contest", viewOf(open()), { contest: { simulated: 0, waiting: 0, differs: 0, sent: 0, refused: 0 } }],
      ["pool", viewOf(open()), { pool: { error: "x" } }],
      ["kind", viewOf(open(), open({ kind: ReaderKind.SupplyAtMost })), {}],
      ["deadline", viewOf(open({ deadlineAt: NOW })), {}],
      ["status", viewOf(open(), { status: Status.Contested }), {}],
      ["status", viewOf({ status: Status.Settling }), {}],
    ];
    for (const [why, view, change] of cases) expect(paceOf(view, { ...QUIET, ...change }).hot).toBe(why);
  });

  test("the wait: the cycle while hot; else the next turn plus a second, between the cycle and the idle cap", () => {
    expect(waitMs({ hot: "attempt", dueInSecs: 5 }, 15_000, 90_000)).toBe(15_000);
    expect(waitMs({ hot: null, dueInSecs: null }, 15_000, 90_000)).toBe(90_000);
    expect(waitMs({ hot: null, dueInSecs: 40 }, 15_000, 90_000)).toBe(41_000);
    expect(waitMs({ hot: null, dueInSecs: 2 }, 15_000, 90_000)).toBe(15_000);
    expect(waitMs({ hot: null, dueInSecs: 4_000 }, 15_000, 90_000)).toBe(90_000);
  });

  test("a poke ends the wait early, never before its floor; one made before the wait is kept for it", async () => {
    const pokes = createPokeWait();
    let t = Date.now();
    expect(await pokes.wait(0, 30)).toBe("timer");
    expect(Date.now() - t).toBeGreaterThanOrEqual(25);
    t = Date.now();
    setTimeout(() => pokes.poke(), 5);
    expect(await pokes.wait(40, 5_000)).toBe("poke");
    expect(Date.now() - t).toBeGreaterThanOrEqual(35);
    pokes.poke();
    t = Date.now();
    expect(await pokes.wait(0, 5_000)).toBe("poke");
    expect(Date.now() - t).toBeLessThan(1_000);
    expect(await pokes.wait(0, 20)).toBe("timer"); // that poke was used
  });

  test("KEEPER_PACE: off by default, on for the primary only, its longest wait never under the cycle", () => {
    const base = { KEEPER_RPC_URL: "https://rpc.test", KEEPER_KEYPAIR: "/k.json", KEEPER_CYCLE_MS: "15000" };
    expect(loadConfig(base).pace).toBeUndefined();
    expect(loadConfig({ ...base, KEEPER_PACE: "on" }).pace).toEqual({ idleMs: 90_000 });
    expect(loadConfig({ ...base, KEEPER_PACE: "on", KEEPER_IDLE_MS: "60000" }).pace).toEqual({ idleMs: 60_000 });
    expect(() => loadConfig({ ...base, KEEPER_PACE: "on", KEEPER_IDLE_MS: "10000" })).toThrow("KEEPER_IDLE_MS");
    expect(() => loadConfig({ ...base, KEEPER_PACE: "yes" })).toThrow("KEEPER_PACE must be on or off");
    const house = { ...base, KEEPER_PACE: "on", KEEPER_MODE: "house", KEEPER_HOUSE_SCHEDULE: "/s.json" };
    expect(loadConfig(house).pace).toBeUndefined();
  });

  test("POST /wake pokes, only when the pace is on; a GET or another path does not", async () => {
    const state: KeeperState = { cluster: "devnet", startedAt: "t0", cycles: 0, last: null, lastError: null };
    let pokes = 0;
    const paced = startHealth(
      "127.0.0.1",
      0,
      () => state,
      undefined,
      () => pokes++,
    );
    const plain = startHealth("127.0.0.1", 0, () => state);
    try {
      const at = (s: { port?: number }, method = "POST") => fetch(`http://127.0.0.1:${s.port}${WAKE_PATH}`, { method });
      expect((await at(paced)).status).toBe(202);
      expect((await at(paced, "GET")).status).toBe(404);
      expect((await at(plain)).status).toBe(404);
      expect(pokes).toBe(1);
    } finally {
      paced.stop(true);
      plain.stop(true);
    }
  });

  test("in a cycle: an open price campaign that does not touch is quiet until its deadline + 60 s; a touch is hot", async () => {
    const kw = await keeperWorld();
    const { campaign } = await openedCampaign(kw, kw.creator);
    const ctx = keeperContext(kw);
    const quiet = await runCycle(ctx, false);
    expect(quiet.counts).toMatchObject({ resolved: 0, refused: 0, failed: 0 });
    const { deadlineAt } = readCampaignOf(kw, campaign);
    expect(quiet.pace).toEqual({ hot: null, dueInSecs: Number(deadlineAt + NO_AFTER_DEADLINE_SECS - now(kw.client)) });
    touchBtc(kw);
    const touched = await runCycle(ctx, false);
    expect(touched.counts.resolved).toBe(1);
    expect(touched.pace.hot).toBe("attempt");
  });
});
