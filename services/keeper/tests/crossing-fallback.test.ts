/**
 * Purpose: F9's crossing never ends in a void the keeper could have prevented (Sprint 51 fix round, lane qs; red team H5, M4, L2;
 *          diff audit H1, M1, L3, L8, L10): an epoch's record is the program's for the whole of epoch N, so the keeper does not
 *          call it `lapsed` 300 s after the deadline (a 12-minute outage ends in the right result); the armed duty keeps its short
 *          retries until the program's window ends; when its read budget is spent (a long outage) the cycle records the crossing
 *          itself, every run, and alerts after two cycles while there is time; a standby with its gate closed sends nothing;
 *          a pot no longer open is forgotten; the fake program refuses `cake_resolve` before the deadline as the real one does.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";

import { stillMatters } from "../src/clock-aim";
import { SLOTS_PER_EPOCH } from "../src/clock-rules";
import { crossingState, crossingSubject } from "../src/crossing-rules";
import { ACTUAL_MS, deadlineIn, S0, slotAt, T0 } from "./kit/clock-sim";
import { harness, POT, when } from "./kit/crossing-kit";

const E0 = S0 / SLOTS_PER_EPOCH;
const unix = BigInt(T0 / 1_000);
const chain = (o: { slot?: bigint; epoch?: bigint; at?: bigint }) => ({
  slot: o.slot ?? S0,
  epoch: o.epoch ?? E0,
  unixTimestamp: o.at ?? unix,
});

describe("an epoch's crossing is the program's for the whole of epoch N", () => {
  test("due while the epoch runs whatever the time, lapsed only after it; a slot's window is still the deadline's grace", () => {
    const epoch = when({ field: 1, n: E0, d: unix - 700n });
    expect(crossingState(epoch, chain({}))).toBe("due");
    expect(crossingState(epoch, chain({ epoch: E0 + 1n }))).toBe("lapsed");
    const slot = when({ field: 0, n: S0 - 1n, d: unix - 700n });
    expect(crossingState(slot, chain({}))).toBe("lapsed");
  });

  test("the keeper down across the deadline and its grace is back inside the epoch: the crossing is recorded, nothing voids", async () => {
    const h = await harness(ACTUAL_MS);
    h.aim({ slot: 0n, epoch: E0 });
    const cake = when({ field: 1, n: E0, d: unix - 700n }); // twelve minutes past the deadline
    await h.crossings.plan(h.view(cake), h.landing, h.c.now());
    await h.c.runUntil(T0 + 10_000);
    expect(h.sentAt.map((s) => s.resolve)).toEqual([false]);
    expect(h.alerts).toEqual([]);
  });

  test("the short retries last until the program stops taking the record, not until the deadline", () => {
    const slot = when({ field: 0, n: S0, d: unix });
    const stand = crossingSubject(slot) as never;
    expect(stillMatters(stand, chain({ at: unix + 100n }))).toBe(true); // past the deadline, inside the 300 s grace
    expect(stillMatters(stand, chain({ at: unix + 301n }))).toBe(false);
    const epoch = crossingSubject(when({ field: 1, n: E0, d: unix - 700n })) as never;
    expect(stillMatters(epoch, chain({}))).toBe(true);
    expect(stillMatters(epoch, chain({ epoch: E0 + 1n }))).toBe(false);
  });
});

describe("the crossing has its own fallback in the run", () => {
  test("a 5-minute outage around slot N spends the duty's reads; the cycle records once the service is back, alerted after two cycles", async () => {
    const h = await harness(ACTUAL_MS);
    const N = S0 + 8n;
    h.aim({ slot: N, epoch: null });
    h.outage.from = T0 + 500;
    h.outage.to = T0 + 300_000;
    const cake = () => when({ field: 0, n: N, d: deadlineIn(3_600), done: h.sentAt.length > 0 });
    for (let s = 0; s <= 420; s += 60) {
      await h.c.runUntil(T0 + s * 1_000);
      await h.crossings.plan(h.view(cake()), h.landing, h.c.now());
    }
    await h.c.runUntil(T0 + 430_000);
    expect(h.sentAt.length).toBe(1);
    expect(h.sentAt[0]!.unix >= unix + 300n).toBe(true); // the first cycle after the outage
    expect(h.alerts).toEqual([`crossing_missed:${POT}:due`]);
    expect(h.sentAt[0]!.resolve).toBe(false);
  });

  test("a standby whose gate is closed arms nothing and records nothing", async () => {
    const h = await harness(ACTUAL_MS, { active: () => false });
    h.aim({ slot: S0 + 8n, epoch: null });
    const cake = when({ field: 0, n: S0 + 8n, d: deadlineIn(3_600) });
    expect(await h.crossings.plan(h.view(cake), h.landing, h.c.now())).toBe(0);
    await h.c.runUntil(T0 + 130_000);
    await h.crossings.plan(h.view(cake), h.landing, h.c.now());
    expect(h.sentAt).toEqual([]);
  });

  test("a pot no longer open is forgotten: the lapsed alert is said again if it comes back", async () => {
    const h = await harness(ACTUAL_MS);
    const lapsed = when({ field: 0, n: S0 - 1n, d: unix - 1_000n });
    await h.crossings.plan(h.view(lapsed), h.landing, h.c.now());
    await h.crossings.plan(h.view(null), h.landing, h.c.now());
    await h.crossings.plan(h.view(lapsed), h.landing, h.c.now());
    expect(h.alerts).toEqual([`crossing_missed:${POT}`, `crossing_missed:${POT}`]);
  });

  test("the fake program refuses a resolution before the deadline, as the real one: the duty acts in the deadline's own second", async () => {
    const h = await harness(ACTUAL_MS);
    const D = deadlineIn(90);
    const N = slotAt(D, 60);
    h.aim({ slot: N, epoch: null });
    h.gate.deadline = D;
    await h.crossings.plan(h.view(when({ field: 0, n: N, d: D })), h.landing, h.c.now());
    await h.c.runUntil(T0 + 240_000);
    expect(h.sentAt.map((s) => s.resolve)).toEqual([true]);
    expect(h.sentAt[0]!.unix >= D).toBe(true);
  });
});
