/**
 * Purpose: Vitrine's numbers (services/vitrine/src/shape.ts) on synthetic rows: the conveyor and its leakiest step,
 *          today's cap as brot_claim_batch reads it, the guard's rates and the next batch, the best category and
 *          text only past the minimum sample (the best category by the people its emails bring, not by clicks), the
 *          median, the deck's drop-off and the counter's rows (leads.ts), with a reply and an open call request.
 *          The queue, the steps' base and the guarded reads are in queue-read.test.ts.
 * Version: 0.2.0 (2026-11-03: Call asked, people per rate, replied and the open call on the counter)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { describe, expect, test } from "bun:test";

import { counterOf, plain } from "../../services/vitrine/src/leads";
import { capOf, conveyorOf, deckOf, leakiest, median, ovenOf, ratesOf } from "../../services/vitrine/src/shape";

describe("the conveyor", () => {
  const row = {
    sent: 1000,
    delivered: 900,
    opened: 300,
    clicked: 90,
    welcome: 80,
    deck: 40,
    croissant: 4,
    hot: 2,
    table_: 1,
    warm: 5,
  };

  test("keeps the steps in order and reads table_ as the table", () => {
    const { steps, warm } = conveyorOf(row);
    expect(steps.map((s) => s.step)).toEqual([
      "sent",
      "delivered",
      "opened",
      "clicked",
      "welcome",
      "deck",
      "croissant",
      "call",
      "hot",
      "table",
    ]);
    expect(steps.at(-1)?.count).toBe(1);
    expect(warm).toBe(5);
  });

  test("names the step that keeps the smallest share of the one before", () => {
    expect(leakiest(conveyorOf(row).steps)).toBe("croissant");
    expect(leakiest(conveyorOf({}).steps)).toBeNull();
  });

  test("a step behind fewer than 20 people is never called the leak", () => {
    const live = {
      sent: 2814,
      delivered: 2467,
      opened: 968,
      clicked: 368,
      welcome: 371,
      deck: 6,
      croissant: 1,
      hot: 1,
      table_: 0,
    };
    expect(leakiest(conveyorOf(live).steps)).toBe("deck");
  });
});

describe("the oven", () => {
  const ramp = { plan: { "2026-11-02": 2000 }, step: 100, start: "2026-10-31", max_touch1: 1200, max_total: 2000 };

  test("today's cap follows the plan, max_total and the day's own cap", () => {
    expect(capOf({}, ramp, "2026-11-02")).toBe(2000);
    expect(capOf({ cap_date: "2026-11-02", cap_today: 500 }, ramp, "2026-11-02")).toBe(500);
    expect(capOf({ cap_date: "2026-11-01", cap_today: 500 }, ramp, "2026-11-02")).toBe(2000);
    expect(capOf({}, { step: 100, start: "2026-10-31", max_touch1: 1200 }, "2026-11-02")).toBe(300);
  });

  test("reads the guard's window and rounds the next batch up to the scheduler's ten minutes", () => {
    const now = new Date("2026-11-02T12:03:00Z");
    const oven = ovenOf(
      {
        sending: { paused: false },
        guard: { min_sample: 50, max_bounce_rate: 0.12 },
        ramp,
        today: "2026-11-02",
        sent_today: 700,
        last_batch_at: "2026-11-02T11:50:30Z",
        window_total: 200,
        window_bounced: 6,
        window_deferred: 0,
      },
      now,
    );
    expect(oven.guard.bounceRate).toBeCloseTo(0.03);
    expect(oven.nextBatchAt).toBe("2026-11-02T12:10:00.000Z");
    expect(oven.paused).toBe(false);
  });

  test("a paused oven has a reason and no next batch", () => {
    const oven = ovenOf(
      {
        sending: { paused: true, reason: "guard", at: "2026-11-02T10:00:00Z" },
        last_batch_at: "2026-11-02T09:00:00Z",
        today: "2026-11-02",
      },
      new Date(),
    );
    expect(oven).toMatchObject({ paused: true, reason: "guard", nextBatchAt: null });
    expect(oven.guard.bounceRate).toBeNull();
  });
});

describe("rates", () => {
  test("the best category (by people, not clicks) and text need the minimum sample", () => {
    const r = ratesOf([
      { kind: "category", key: "5", sent: 40, opened: 30, clicked: 30, people: 20 },
      { kind: "category", key: "3", sent: 500, opened: 150, clicked: 75, people: 5 },
      { kind: "category", key: "1", sent: 400, opened: 110, clicked: 35, people: 12 },
      { kind: "variant", key: "A", sent: 1000, opened: 300, clicked: 100 },
      { kind: "variant", key: "B", sent: 1000, opened: 340, clicked: 120 },
    ]);
    expect(r.bestCategory?.key).toBe("1");
    expect(r.bestCategory?.peopleRate).toBeCloseTo(0.03);
    expect(r.variants[0].peopleRate).toBe(0);
    expect(r.bestVariant?.key).toBe("B");
    expect(r.categories.map((c) => c.key)).toEqual(["1", "3", "5"]);
  });

  test("no rows, no best", () => {
    expect(ratesOf([])).toMatchObject({ bestCategory: null, bestVariant: null });
  });
});

test("the median of an even and an odd list, and of nothing", () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 2, 3])).toBe(2.5);
  expect(median([])).toBeNull();
});

test("the deck names the slide after which most people left", () => {
  const deck = deckOf([
    { idx: 0, label: "Title", leads: 10 },
    { idx: 1, label: "Problem", leads: 9 },
    { idx: 2, label: "Money", leads: 4 },
  ]);
  expect(deck.dropAfter).toBe(1);
  expect(deckOf([]).dropAfter).toBeNull();
});

test("a counter row names the lead (name, email, handle) but no form text rides in its event details", () => {
  const [row] = counterOf([
    {
      id: 7,
      code: "abc123def456",
      name: "  Ana\u0007 Souza ",
      email: "ana@example.com",
      handle: "@ana",
      category: 3,
      stage: "hot",
      points: 62,
      profile: "investor",
      slides: 9,
      last_type: "screen",
      last_details: { index: 4, fields: { handle: "@someone", name: "A Person" } },
      last_at: "2026-11-02T10:00:00Z",
      croissant_id: 2,
      croissant_status: "requested",
      croissant_at: "2026-11-02T09:00:00Z",
      replied: true,
      call_id: 3,
      call_slot1: "2026-11-05T17:00:00Z",
      call_slot2: new Date("2026-11-06T13:30:00Z"),
      call_at: "2026-11-03T12:00:00Z",
    },
  ]);
  expect(row).toMatchObject({ replied: true, call: { id: 3, slot1: "2026-11-05T17:00:00.000Z" } });
  expect(row.call?.slot2).toBe("2026-11-06T13:30:00.000Z");
  expect(row).toMatchObject({ id: 7, code: "abc123def456", category: 3, croissant: { id: 2, status: "requested" } });
  expect(row).toMatchObject({ name: "Ana Souza", email: "ana@example.com", handle: "@ana" });
  expect(row.last?.detail).toEqual({ index: 4 });
  expect(JSON.stringify(row)).not.toContain("@someone");
  expect(JSON.stringify(row)).not.toContain("A Person");
});

test("a lead with no name, email or handle shows nulls, and long text is cut", () => {
  const [row] = counterOf([{ id: 1, code: "x", name: "   ", email: null, stage: "warm", handle: "h".repeat(90) }]);
  expect(row).toMatchObject({ name: null, email: null, replied: false, call: null });
  expect(row.handle).toHaveLength(60);
  expect(plain(42, 10)).toBeNull();
});
