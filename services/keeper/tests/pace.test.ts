/**
 * Purpose: the keeper's pace (src/pace.ts, src/wake-slot.ts, RPC round 3 and its review):
 *          - a cycle read below the signalled slot, or that tried a resolution, has settlement work, re-reads contests,
 *            ran the pool task, holds a campaign of another kind, one past its deadline, or a contested or settling
 *            one, or knows a pot (Sprint 52's merge: the pots' duties follow no pusher's signal), keeps the old cadence;
 *          - otherwise the next cycle waits for a price write or the next turn on the clock (a deadline + 60 s, a review
 *            end), at most KEEPER_IDLE_MS (40 s), never under the cycle;
 *          - the wait ends early on a poke, never before its floor; a poke made before it is kept for it; the highest
 *            signalled slot is handed over once;
 *          - a /wake body names a slot, or is ignored; the head batch is read once at that slot; a node behind it
 *            (the node's -32016 answer, through Kit's own client) is read once without it and the cycle marked
 *            behind: no retry, no pause (the second review);
 *          - KEEPER_PACE: off by default, on for the primary only, its longest wait from the cycle to 40 s;
 *          - POST /wake pokes with its slot only when the pace is on; off, it is not routed;
 *          - in a cycle on the program's binary: an open price campaign that does not touch is quiet, with its
 *            deadline + 60 s as the next turn; its touch is an attempt, which keeps the cadence.
 * Version: 0.3.0 (the second review: one bounded try, the cap enforced, no route when off; 0.2.0, the review: the
 *          slot, the 40 s cap; 0.1.0)
 * Sprint:  outside the roadmap (RPC round 3, 2026-11-23). The cycle test needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import { ReaderKind, rpcFor, Status } from "@brot/sdk/read";

import { openedCampaign } from "../../../tests/brot/flows";
import { now } from "../../../tests/brot/setup";
import { fetchMany } from "../src/chain";
import { loadConfig } from "../src/config";
import { runCycle, type CycleReport } from "../src/cycle";
import { startHealth, WAKE_PATH, type KeeperState } from "../src/health";
import { createPokeWait, NO_AFTER_DEADLINE_SECS, paceOf, waitMs } from "../src/pace";
import { readAtSlot, SLOT_LEAD_MAX, wakeFor, wakeSlot } from "../src/wake-slot";
import { keeperContext, keeperWorld, readCampaignOf, touchBtc } from "./kit/settle-world";

const NOW = 1_800_000_000n;
type Shape = { status: Status; kind?: ReaderKind; deadlineAt?: bigint; reviewEndsAt?: bigint };
const viewOf = (...campaigns: Shape[]) =>
  ({
    chain: { slot: 7n, epoch: 0n, unixTimestamp: NOW },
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
const quiet = (dueInSecs: number | null) => ({ hot: null, dueInSecs, slot: 7 });

/** Kit's own client over a stand-in node: `answers` in order, each a result or a JSON-RPC error, as the node writes. */
function nodeRpc(answers: ({ result: unknown } | { error: { code: number; message: string } })[]) {
  const bodies: { method: string; params: unknown[] }[] = [];
  const fetchStub = (async (_url: unknown, init?: { body?: unknown }) => {
    const request = JSON.parse(String(init?.body)) as { id: unknown; method: string; params: unknown[] };
    bodies.push(request);
    const answer = answers.shift() ?? { error: { code: -32603, message: "no more answers" } };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, ...answer }), {
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { rpc: rpcFor("http://127.0.0.1:9"), bodies, fetchStub };
}
const BEHIND = { error: { code: -32016, message: "Minimum context slot has not been reached" } };
const READ_AT = (slot: number) => ({ result: { context: { slot }, value: [null] } });
const KEY = "11111111111111111111111111111111";

describe("the keeper's pace", () => {
  test("quiet price campaigns wait for their next turn; any work, kind or state keeps the cadence", () => {
    expect(paceOf(viewOf(open(), open({ deadlineAt: NOW + 100n })), QUIET)).toEqual(
      quiet(100 + Number(NO_AFTER_DEADLINE_SECS)),
    );
    const review = { status: Status.InReview, reviewEndsAt: NOW + 30n };
    expect(paceOf(viewOf(open(), review), QUIET).dueInSecs).toBe(30);
    expect(paceOf(viewOf(), QUIET)).toEqual(quiet(null));
    const behind = { ...viewOf(open()), behind: true, contextSlot: 99n };
    expect(paceOf(behind, QUIET)).toMatchObject({ hot: "slot", slot: 99 });
    const cases: [string, ReturnType<typeof viewOf>, object][] = [
      ["attempt", viewOf(open()), { counts: { ...QUIET.counts, refused: 1 } }],
      ["attempt", viewOf(open()), { counts: { ...QUIET.counts, failed: 1 } }],
      ["settlement", viewOf(open()), { settle: { ...QUIET.settle, pending: { tally: 0, finalize: 1 } } }],
      ["settlement", viewOf(open()), { settle: { ...QUIET.settle, landed: 1 } }],
      ["contest", viewOf(open()), { contest: { simulated: 0, waiting: 0, differs: 0, sent: 0, refused: 0 } }],
      ["pool", viewOf(open()), { pool: { error: "x" } }],
      ["kind", viewOf(open(), open({ kind: ReaderKind.SupplyAtMost })), {}],
      // The merge of `main` (Sprint 52): a pot the keeper knows has duties on no pusher's signal (pot-duty.ts).
      ["pot", { ...viewOf(open()), pots: [{}] as never }, {}],
      ["deadline", viewOf(open({ deadlineAt: NOW })), {}],
      ["status", viewOf(open(), { status: Status.Contested }), {}],
      ["status", viewOf({ status: Status.Settling }), {}],
    ];
    for (const [why, view, change] of cases) expect(paceOf(view, { ...QUIET, ...change }).hot).toBe(why);
  });

  test("the wait: the cycle while hot; else the next turn plus a second, between the cycle and the 40 s cap", () => {
    expect(waitMs({ hot: "attempt", dueInSecs: 5, slot: 1 }, 15_000, 40_000)).toBe(15_000);
    expect(waitMs(quiet(null), 15_000, 40_000)).toBe(40_000);
    expect(waitMs(quiet(30), 15_000, 40_000)).toBe(31_000);
    expect(waitMs(quiet(2), 15_000, 40_000)).toBe(15_000);
    expect(waitMs(quiet(4_000), 15_000, 40_000)).toBe(40_000);
  });

  test("a poke ends the wait early, never before its floor; one made before is kept; the highest slot once", async () => {
    const pokes = createPokeWait();
    let t = Date.now();
    expect(await pokes.wait(0, 30)).toBe("timer");
    expect(Date.now() - t).toBeGreaterThanOrEqual(25);
    t = Date.now();
    setTimeout(() => pokes.poke(500), 5);
    expect(await pokes.wait(40, 5_000)).toBe("poke");
    expect(Date.now() - t).toBeGreaterThanOrEqual(35);
    pokes.poke(700);
    pokes.poke(null);
    pokes.poke(600);
    t = Date.now();
    expect(await pokes.wait(0, 5_000)).toBe("poke");
    expect(Date.now() - t).toBeLessThan(1_000);
    expect(pokes.takeSlot()).toBe(700);
    expect(pokes.takeSlot()).toBeNull();
    expect(await pokes.wait(0, 20)).toBe("timer"); // those pokes were used
  });

  test("a /wake body names a slot, or is ignored", () => {
    expect(wakeSlot("123456", null)).toBe(123_456);
    expect(wakeSlot(" 1000 \n", 900)).toBe(1_000);
    expect(wakeSlot(String(900 + SLOT_LEAD_MAX), 900)).toBe(900 + SLOT_LEAD_MAX);
    for (const body of ["", "0", "-5", "12a", "1e9", "99999999999999999", String(901 + SLOT_LEAD_MAX)])
      expect(wakeSlot(body, 900)).toBeNull();
  });

  test("the head batch at the slot: one bounded read; a node behind it, one plain read and behind", async () => {
    const real = globalThis.fetch;
    try {
      const reached = nodeRpc([READ_AT(501)]);
      globalThis.fetch = reached.fetchStub;
      const at = await readAtSlot((min) => fetchMany(reached.rpc, [KEY], min), 500n);
      expect(at).toMatchObject({ behind: false, value: { calls: 1, slot: 501n } });
      expect(reached.bodies[0]!.params[1]).toMatchObject({ commitment: "confirmed", minContextSlot: 500 });

      // A forged or early slot costs one refused read and one plain read: no retry, no pause.
      const behind = nodeRpc([BEHIND, READ_AT(499), READ_AT(600)]);
      globalThis.fetch = behind.fetchStub;
      const started = Date.now();
      expect(await readAtSlot((min) => fetchMany(behind.rpc, [KEY], min), 5_600n)).toMatchObject({
        behind: true,
        value: { slot: 499n },
      });
      expect(Date.now() - started).toBeLessThan(500);
      expect(behind.bodies.map((b) => (b.params[1] as { minContextSlot?: number }).minContextSlot)).toEqual([
        5_600,
        undefined,
      ]);

      const broken = nodeRpc([{ error: { code: -32005, message: "Node is unhealthy" } }]);
      globalThis.fetch = broken.fetchStub;
      await expect(readAtSlot((min) => fetchMany(broken.rpc, [KEY], min), 600n)).rejects.toThrow();
      expect(broken.bodies).toHaveLength(1);
      const plain = nodeRpc([READ_AT(10)]);
      globalThis.fetch = plain.fetchStub;
      expect(await readAtSlot((min) => fetchMany(plain.rpc, [KEY], min), null)).toMatchObject({ behind: false });
      expect(plain.bodies[0]!.params[1]).not.toHaveProperty("minContextSlot");
    } finally {
      globalThis.fetch = real;
    }
  });

  test("KEEPER_PACE: off by default, on for the primary only, its longest wait never under the cycle", () => {
    const base = { KEEPER_RPC_URL: "https://rpc.test", KEEPER_KEYPAIR: "/k.json", KEEPER_CYCLE_MS: "15000" };
    expect(loadConfig(base).pace).toBeUndefined();
    expect(loadConfig({ ...base, KEEPER_PACE: "on" }).pace).toEqual({ idleMs: 40_000 });
    expect(loadConfig({ ...base, KEEPER_PACE: "on", KEEPER_IDLE_MS: "30000" }).pace).toEqual({ idleMs: 30_000 });
    expect(loadConfig({ ...base, KEEPER_PACE: "on", KEEPER_IDLE_MS: "15000" }).pace).toEqual({ idleMs: 15_000 });
    for (const idle of ["10000", "40001", "90000"])
      expect(() => loadConfig({ ...base, KEEPER_PACE: "on", KEEPER_IDLE_MS: idle })).toThrow(
        "KEEPER_IDLE_MS must be from KEEPER_CYCLE_MS to 40000",
      );
    // A cycle over 40 s leaves the pace no wait to take: refused at load.
    expect(() => loadConfig({ ...base, KEEPER_CYCLE_MS: "60000", KEEPER_PACE: "on" })).toThrow("KEEPER_IDLE_MS");
    expect(() => loadConfig({ ...base, KEEPER_PACE: "yes" })).toThrow("KEEPER_PACE must be on or off");
    const house = { ...base, KEEPER_PACE: "on", KEEPER_MODE: "house", KEEPER_HOUSE_SCHEDULE: "/s.json" };
    expect(loadConfig(house).pace).toBeUndefined();
  });

  test("POST /wake pokes with its slot only when KEEPER_PACE is on; off, it is not routed (404)", async () => {
    const state: KeeperState = { cluster: "devnet", startedAt: "t0", cycles: 0, last: null, lastError: null };
    const base = { KEEPER_RPC_URL: "https://rpc.test", KEEPER_KEYPAIR: "/k.json", KEEPER_CYCLE_MS: "15000" };
    const slots: (number | null)[] = [];
    const poke = (slot: number | null) => void slots.push(slot);
    const on = wakeFor(loadConfig({ ...base, KEEPER_PACE: "on" }).pace, poke, () => 1_000);
    const off = wakeFor(loadConfig(base).pace, poke, () => 1_000);
    expect(off).toBeUndefined();
    const paced = startHealth("127.0.0.1", 0, () => state, undefined, on);
    const plain = startHealth("127.0.0.1", 0, () => state, undefined, off);
    try {
      const at = (s: { port?: number }, method = "POST", body?: string) =>
        fetch(`http://127.0.0.1:${s.port}${WAKE_PATH}`, { method, ...(body === undefined ? {} : { body }) });
      expect((await at(paced, "POST", "1200")).status).toBe(202);
      expect((await at(paced)).status).toBe(202);
      expect((await at(paced, "POST", "9".repeat(100))).status).toBe(202);
      expect((await at(paced, "POST", String(1_000 + SLOT_LEAD_MAX + 1))).status).toBe(202);
      expect((await at(paced, "GET")).status).toBe(404);
      expect((await at(plain, "POST", "1200")).status).toBe(404);
      expect(slots).toEqual([1_200, null, null, null]);
    } finally {
      paced.stop(true);
      plain.stop(true);
    }
  });

  test("in a cycle: an open price campaign that does not touch is quiet until its deadline + 60 s; a touch is hot", async () => {
    const kw = await keeperWorld();
    const { campaign } = await openedCampaign(kw, kw.creator);
    const ctx = keeperContext(kw);
    const calm = await runCycle(ctx, false);
    expect(calm.counts).toMatchObject({ resolved: 0, refused: 0, failed: 0 });
    const { deadlineAt } = readCampaignOf(kw, campaign);
    const due = Number(deadlineAt + NO_AFTER_DEADLINE_SECS - now(kw.client));
    expect(calm.pace).toMatchObject({ hot: null, dueInSecs: due });
    touchBtc(kw);
    const touched = await runCycle(ctx, false);
    expect(touched.counts.resolved).toBe(1);
    expect(touched.pace.hot).toBe("attempt");
  });
});
