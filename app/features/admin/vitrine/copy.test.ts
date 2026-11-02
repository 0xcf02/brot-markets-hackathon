/**
 * Purpose: Baked's line (copy.ts, bakedSays) on synthetic overviews, in its order of urgency: the oven off first, then
 *          the guard near its line (only past its sample), investors waiting on a Croissant, hot leads, the leakiest
 *          step, nothing sent, and a steady day; and the formats a tile shows. Also checks that a sample overview
 *          passes the schema the page reads with.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { describe, expect, test } from "bun:test";

import { bakedSays, hours, pct } from "./copy";
import { OverviewSchema, type Lead, type Overview } from "./schemas";

const lead = (over: Partial<Lead> = {}): Lead => ({
  id: 1,
  code: "abc123def456",
  name: null,
  email: null,
  handle: null,
  category: 3,
  stage: "warm",
  points: 20,
  profile: null,
  slides: 0,
  last: null,
  croissant: null,
  ...over,
});

const base = (): Overview =>
  OverviewSchema.parse({
    asOf: "2026-11-02T12:00:00.000Z",
    conveyor: { steps: [{ step: "sent", count: 100 }], warm: 0, leakiest: null },
    oven: {
      paused: false,
      reason: null,
      pausedAt: null,
      capToday: 2000,
      capSetToday: false,
      sentToday: 700,
      lastBatchAt: null,
      nextBatchAt: null,
      guard: { sample: 200, minSample: 50, bounceRate: 0.02, deferredRate: 0, maxBounce: 0.12, maxDeferred: 0.5 },
    },
    days: [],
    rates: { categories: [], variants: [], bestCategory: null, bestVariant: null },
    hoursToHot: null,
    hotMeasured: 0,
    deck: { slides: [], dropAfter: null },
    profiles: [],
    counter: [],
    feed: [],
    machine: { collectorSince: null, lastListmonk: null, lastWelcome: null, suppressed: 0 },
    umami: null,
  });

describe("Baked's line", () => {
  test("a steady day, then nothing sent", () => {
    expect(bakedSays(base())).toEqual({ pose: "approve", text: "700 of 2,000 out today. Steady." });
    const o = base();
    o.oven.sentToday = 0;
    expect(bakedSays(o).pose).toBe("tired");
  });

  test("the oven off comes before everything", () => {
    const o = base();
    o.oven.paused = true;
    o.oven.reason = "guard";
    o.counter = [lead({ stage: "hot" })];
    expect(bakedSays(o)).toMatchObject({ pose: "sulking", text: expect.stringContaining(": guard.") });
  });

  test("the guard speaks near its line, but only past its sample", () => {
    const o = base();
    o.oven.guard.bounceRate = 0.1;
    expect(bakedSays(o).pose).toBe("impatient");
    o.oven.guard.sample = 10;
    expect(bakedSays(o).pose).toBe("approve");
  });

  test("a waiting Croissant before hot leads, hot leads before the leak", () => {
    const o = base();
    o.conveyor.leakiest = "asked";
    expect(bakedSays(o).pose).toBe("skeptical");
    o.counter = [lead({ stage: "hot" }), lead({ id: 2, stage: "hot" })];
    expect(bakedSays(o)).toEqual({ pose: "point", text: "2 hot leads on the counter. Someone call them." });
    o.counter.push(lead({ id: 3, croissant: { id: 9, status: "requested", at: null } }));
    expect(bakedSays(o)).toEqual({
      pose: "tapping",
      text: "One investor asked for the Croissant and is waiting on us.",
    });
  });
});

test("the formats", () => {
  expect(pct(null)).toBe("—");
  expect(pct(0.1234)).toBe("12.3%");
  expect(hours(0.5)).toBe("30 min");
  expect(hours(5)).toBe("5.0 h");
  expect(hours(72)).toBe("3.0 days");
});
