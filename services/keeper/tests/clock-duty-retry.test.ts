/**
 * Purpose: kind 9's duties survive one failure (Sprint 46's fix round; red team H3, M1, M5, M6; coordinator L-1, L-2;
 *          diff audit M-3), on the simulated cluster (tests/kit/clock-sim.ts): a failed Clock read (a 429), a failed
 *          send and a `notYet` before the deadline are retried within the moment's one budget, and the YES still lands
 *          before the deadline; a failed read minutes ahead costs at most a read a minute; duties due together share
 *          one Clock read and land in turn; an unreadable pace aims by the fast bound and still lands, and reports it
 *          once; a standby whose gate is closed reads nothing; and `status` lists the armed duties for `/healthz`.
 * Version: 0.1.0
 * Sprint:  46 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";

import { retryIn } from "../src/clock-aim";
import { createPaceCache, FAILED_TTL_MS } from "../src/slot-pace";
import { ACTUAL_MS, deadlineIn, harness, open, slotAt, T0 } from "./kit/clock-sim";

const yesBefore = (before: number) => {
  const D = deadlineIn(60);
  return { D, N: slotAt(D, -before), o: open({ target: slotAt(D, -before), deadlineAt: D }) };
};

describe("one failure is retried within the moment's budget", () => {
  test("a failed Clock read (a 429) near the crossing: retried, and the YES lands before the deadline", async () => {
    const { D, N, o } = yesBefore(5);
    const h = harness(ACTUAL_MS * 1.25, { failReads: new Set([1, 2, 3]) });
    await h.duties.plan([o], h.c.chain(), h.c.now());
    await h.c.runUntil(T0 + 120_000);
    const [r] = h.landed();
    expect(r!.at.slot >= N && r!.at.unixTimestamp <= D).toBe(true);
    expect(h.reads()).toBeLessThanOrEqual(40);
  });

  test("a failed send: retried at once, landed before the deadline", async () => {
    const { D, o } = yesBefore(5);
    const h = harness(ACTUAL_MS, { attempts: new Map([[0, "failed"]]) });
    await h.duties.plan([o], h.c.chain(), h.c.now());
    await h.c.runUntil(T0 + 120_000);
    expect(h.resolved.map((r) => r.attempt)).toEqual(["failed", "resolved"]);
    expect(h.landed()[0]!.at.unixTimestamp <= D).toBe(true);
    expect(h.resolved[1]!.at.slot - h.resolved[0]!.at.slot).toBeLessThanOrEqual(3n);
  });

  test("a notYet (the program saw it otherwise) is re-armed, never dropped", async () => {
    const { D, o } = yesBefore(5);
    const h = harness(ACTUAL_MS, { attempts: new Map([[0, "notYet"]]) });
    await h.duties.plan([o], h.c.chain(), h.c.now());
    await h.c.runUntil(T0 + 120_000);
    expect(h.resolved.map((r) => r.attempt)).toEqual(["notYet", "resolved"]);
    expect(h.landed()[0]!.at.unixTimestamp <= D).toBe(true);
  });

  test("a failed read minutes ahead waits half the time left, at most a minute; at the moment, a quarter second", () => {
    expect([retryIn(0, 240_000), retryIn(5, 100_000), retryIn(0, 10_000), retryIn(0, 0), retryIn(4, -5)]).toEqual([
      60_000, 50_000, 5_000, 250, 1_000,
    ]);
  });

  test("a Clock that always fails spends the budget once, alerts once and leaves the campaign to the cycle", async () => {
    const { o } = yesBefore(5);
    const h = harness(ACTUAL_MS, { failReads: new Set(Array.from({ length: 100 }, (_, i) => i)) });
    await h.duties.plan([o], h.c.chain(), h.c.now());
    await h.c.runUntil(T0 + 3_600_000);
    expect([h.reads(), h.alerts, h.duties.armed()]).toEqual([40, [`budget_spent:${o.address}`], []]);
  });
});

describe("duties due together", () => {
  test("three campaigns of one moment share each Clock read and land one after the other", async () => {
    const D = deadlineIn(60);
    const N = slotAt(D, -5);
    const three = [1, 2, 3].map(() => open({ target: N, deadlineAt: D }));
    const one = harness(ACTUAL_MS);
    await one.duties.plan([three[0]!], one.c.chain(), one.c.now());
    await one.c.runUntil(T0 + 120_000);
    const h = harness(ACTUAL_MS);
    expect(await h.duties.plan(three, h.c.chain(), h.c.now())).toBe(3);
    await h.c.runUntil(T0 + 120_000);
    expect(h.landed().length).toBe(3);
    expect(h.reads()).toBe(one.reads());
    expect(h.maxInFlight()).toBe(1);
    expect(h.landed().every((r) => r.at.unixTimestamp <= D)).toBe(true);
  });
});

describe("the pace, the standby and the status", () => {
  test("an unreadable pace aims by the fast bound and still lands; the cache reports it once and keeps the failure", async () => {
    const { D, N, o } = yesBefore(5);
    const problems: string[] = [];
    let [t, calls] = [0, 0];
    const cache = createPaceCache(
      async () => (calls++, null),
      () => t,
      (problem) => void problems.push(problem),
    );
    const h = harness(ACTUAL_MS, { pace: () => cache.get(600_000) });
    await h.duties.plan([o], h.c.chain(), h.c.now());
    await h.c.runUntil(T0 + 120_000);
    expect(h.landed()[0]!.at.slot >= N && h.landed()[0]!.at.unixTimestamp <= D).toBe(true);
    expect([problems, calls]).toEqual([["unreadable"], 1]);
    t = FAILED_TTL_MS;
    await cache.get(600_000);
    expect([problems, calls]).toEqual([["unreadable"], 2]);
  });

  test("a standby whose gate is closed arms nothing and reads no Clock", async () => {
    const { o } = yesBefore(5);
    const h = harness(ACTUAL_MS, { active: () => false });
    expect(await h.duties.plan([o], h.c.chain(), h.c.now())).toBe(0);
    await h.c.runUntil(T0 + 120_000);
    expect([h.reads(), h.resolved.length]).toEqual([0, 0]);
  });

  test("status lists each armed duty with when it is due and the reads it spent", async () => {
    const { o } = yesBefore(5);
    const h = harness(ACTUAL_MS);
    await h.duties.plan([o], h.c.chain(), h.c.now());
    const [armed] = h.duties.status().armed;
    expect(armed).toMatchObject({ campaign: o.address, reads: 0 });
    expect(armed!.dueInMs).toBeGreaterThan(0);
    await h.c.runUntil(T0 + 120_000);
    expect(h.duties.status()).toMatchObject({ armed: [], landing: 0 });
  });
});
