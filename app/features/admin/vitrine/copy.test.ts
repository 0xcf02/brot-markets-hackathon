/**
 * Purpose: Baked's line (copy-baked.ts, bakedSays) on synthetic overviews, in its order of urgency: the oven off
 *          first, then the guard near its line (only past its sample), a dry pipe (the texts that hold leads back, else
 *          the empty queue; never when the queue is unknown or today's cap is reached), investors waiting on a
 *          Croissant, then on a call, leads held back while the queue flows, hot leads, the leakiest step, nothing
 *          sent, and a steady day; a call's step and a reply in the feed's words; and the formats a tile shows; and
 *          that a sample overview, with its campaign, passes the page's schema (campaign words: copy-campaign.test.ts).
 * Version: 0.3.0 (2026-11-07: the overview's campaign; 0.2.0, 2026-11-03: the dry pipe, the waiting calls)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import { describe, expect, test } from "bun:test";

import { eventOf, hours, pct } from "./copy";
import { bakedSays } from "./copy-baked";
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
  replied: false,
  last: null,
  croissant: null,
  call: null,
  ...over,
});

const call = { id: 4, slot1: "2026-11-05T17:00:00.000Z", slot2: "2026-11-06T13:30:00.000Z", at: null };

const base = (): Overview =>
  OverviewSchema.parse({
    asOf: "2026-11-02T12:00:00.000Z",
    campaign: {
      id: 2,
      slug: "convite",
      name: "Convite",
      status: "running",
      categories: [16, 17, 18],
      maxTouch: 3,
      ramp: {
        start: "2026-11-07",
        plan: {},
        step: 100,
        maxTouch1: 3000,
        maxTotal: 3000,
        batchesPerDay: 13,
        firstHour: 0,
        lastHour: 23,
        capDate: null,
        capToday: null,
      },
      reason: null,
      startedAt: "2026-11-07T12:00:00.000Z",
      stoppedAt: null,
    },
    conveyor: { steps: [{ step: "sent", count: 100, base: null }], warm: 0, leakiest: null },
    oven: {
      paused: false,
      reason: null,
      pausedAt: null,
      capToday: 2000,
      capSetToday: false,
      campaignCap: null,
      masterCap: null,
      sentToday: 700,
      lastBatchAt: null,
      nextBatchAt: null,
      guard: { sample: 200, minSample: 50, bounceRate: 0.02, deferredRate: 0, maxBounce: 0.12, maxDeferred: 0.5 },
      due: 300,
      blocked: [],
    },
    days: [],
    stages: [],
    rates: { categories: [], variants: [], bestCategory: null, bestVariant: null },
    hoursToHot: null,
    hotMeasured: 0,
    deck: { slides: [], dropAfter: null },
    profiles: [],
    counter: [],
    feed: [],
    machine: {
      collectorSince: null,
      lastListmonk: null,
      lastWelcome: null,
      lastMailbox: null,
      replies: { people: 0, auto: 0 },
      suppressed: 0,
    },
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
    o.oven.due = 0;
    o.counter = [lead({ stage: "hot" })];
    expect(bakedSays(o)).toMatchObject({ pose: "sulking", text: expect.stringContaining(": guard.") });
  });

  test("the guard speaks near its line, but only past its sample, and before a dry pipe", () => {
    const o = base();
    o.oven.guard.bounceRate = 0.1;
    o.oven.due = 0;
    expect(bakedSays(o).pose).toBe("impatient");
    expect(bakedSays(o).text).toStartWith("Bounces are at");
    o.oven.guard.sample = 10;
    o.oven.due = 300;
    expect(bakedSays(o).pose).toBe("approve");
  });

  test("an empty queue under today's cap speaks before the waiting investors", () => {
    const o = base();
    o.oven.due = 0;
    o.counter = [lead({ croissant: { id: 9, status: "requested", at: null } }), lead({ id: 2, call })];
    expect(bakedSays(o)).toEqual({
      pose: "deadpan",
      text: "The queue is empty: nothing verified is waiting to go out, and today's cap is not reached.",
    });
    o.oven.sentToday = 2000;
    expect(bakedSays(o).pose).toBe("tapping");
    o.oven.sentToday = 700;
    o.oven.due = null;
    o.oven.blocked = null;
    expect(bakedSays(o).pose).toBe("tapping");
  });

  test("a dry pipe with leads held back names the missing text, by touch", () => {
    const o = base();
    o.oven.due = 0;
    o.oven.blocked = [{ touch: 2, leads: 120 }];
    expect(bakedSays(o)).toEqual({
      pose: "impatient",
      text: "120 leads are due a touch-2 email that has no approved text.",
    });
    o.oven.blocked = [{ touch: 2, leads: 1 }];
    expect(bakedSays(o).text).toBe("1 lead is due a touch-2 email that has no approved text.");
    o.oven.blocked = [
      { touch: 2, leads: 1200 },
      { touch: 3, leads: 5 },
    ];
    expect(bakedSays(o).text).toBe(
      "1,205 leads are due an email that has no approved text (1,200 for touch 2, 5 for touch 3).",
    );
  });

  test("while the queue flows: Croissant, then calls, then held-back leads, then hot leads, then the leak", () => {
    const o = base();
    o.conveyor.leakiest = "deck";
    expect(bakedSays(o).pose).toBe("skeptical");
    o.counter = [lead({ stage: "hot" }), lead({ id: 2, stage: "hot" })];
    expect(bakedSays(o)).toEqual({ pose: "point", text: "2 hot leads on the counter. Someone call them." });
    o.oven.blocked = [{ touch: 3, leads: 40 }];
    expect(bakedSays(o).text).toBe("40 leads are due a touch-3 email that has no approved text.");
    o.counter.push(lead({ id: 3, call }), lead({ id: 4, call }));
    expect(bakedSays(o)).toEqual({
      pose: "tapping",
      text: "2 investors proposed a call time and are waiting on Bernardo.",
    });
    o.counter.pop();
    expect(bakedSays(o).text).toBe("One investor proposed a call time and is waiting on Bernardo.");
    o.counter.push(lead({ id: 5, croissant: { id: 9, status: "requested", at: null } }));
    expect(bakedSays(o)).toEqual({
      pose: "tapping",
      text: "One investor asked for the Croissant and is waiting on us.",
    });
  });
});

test("a call's step and a reply in the feed's words", () => {
  expect(eventOf("schedule", { step: "asked" })).toBe("proposed two call times");
  expect(eventOf("schedule", { step: "confirmed" })).toBe("has a call booked");
  expect(eventOf("schedule", { step: "nope" })).toBe("moved on a call");
  expect(eventOf("reply")).toBe("replied to an email");
  expect(eventOf("odd_type")).toBe("odd type");
});

test("the formats", () => {
  expect(pct(null)).toBe("—");
  expect(pct(0.1234)).toBe("12.3%");
  expect(hours(0.5)).toBe("30 min");
  expect(hours(5)).toBe("5.0 h");
  expect(hours(72)).toBe("3.0 days");
});
