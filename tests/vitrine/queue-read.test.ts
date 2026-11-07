/**
 * Purpose: the Vitrine blind spots of 2026-11-03 on synthetic rows and a fake database: "Visited" is judged against
 *          "Opened" (link scanners inflate "Clicked", so with today's numbers the leak is the page nobody runs, not a
 *          click), the queue (unknown when brot_due cannot be read, empty touches dropped), and overview()'s guarded
 *          reads: with no call_requests or brot_due grant nothing touches them and the page still parses; with them,
 *          the counter carries the open call and the oven its queue; a failing probe or calls read falls back. Every
 *          overview is checked against the panel's own zod contract (app/features/admin/vitrine/schemas.ts).
 * Version: 0.1.0 (2026-11-03)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { describe, expect, test } from "bun:test";

import { OverviewSchema } from "../../app/features/admin/vitrine/schemas";
import { overview, type Sources } from "../../services/vitrine/src/read";
import { conveyorOf, leakiest, queueOf } from "../../services/vitrine/src/shape";

describe("the conveyor's base", () => {
  test("each step is judged against the one before, but Visited against Opened", () => {
    const base = Object.fromEntries(conveyorOf({}).steps.map((s) => [s.step, s.base]));
    expect(base).toMatchObject({
      sent: null,
      delivered: "sent",
      clicked: "opened",
      welcome: "opened",
      call: "croissant",
    });
    expect(base.hot).toBe("call");
  });

  test("with link scanners in Clicked, the leak is the page people never run", () => {
    const today = { sent: 6300, delivered: 5600, opened: 2400, clicked: 1078, welcome: 40, deck: 12, croissant: 1 };
    expect(leakiest(conveyorOf(today).steps)).toBe("welcome");
    expect(leakiest(conveyorOf({ ...today, welcome: 900 }).steps)).toBe("deck");
  });
});

test("the queue is unknown without brot_due, and an empty touch is dropped", () => {
  expect(queueOf(null, null)).toEqual({ due: null, blocked: null });
  expect(
    queueOf({ due: "0" }, [
      { touch: 2, leads: 120 },
      { touch: 3, leads: 0 },
    ]),
  ).toEqual({ due: 0, blocked: [{ touch: 2, leads: 120 }] });
});

type Answer = (text: string) => unknown[];
function fake(answer: Answer) {
  const texts: string[] = [];
  const db = {
    unsafe: async (text: string) => {
      texts.push(text);
      return answer(text);
    },
  };
  return { src: { db, umami: null } as unknown as Sources, texts };
}

const OVEN_ROW = { sending: { paused: false }, ramp: { max_total: 2000 }, today: "2026-11-03", sent_today: 40 };
const CAMPAIGN_ROW = { id: 2, slug: "convite", name: "Convite", status: "running", categories: [16, 17], max_touch: 3 };
const LEAD = { id: 7, code: "abc123def456", stage: "warm", points: 30, slides: 2, replied: true };

function answers(probe: unknown, over: Partial<Record<"counter" | "calls", Answer>> = {}): Answer {
  return (t) => {
    if (t.includes("FROM mail_campaigns c")) return [CAMPAIGN_ROW];
    if (t.includes("has_table_privilege")) {
      if (probe instanceof Error) throw probe;
      return [probe];
    }
    if (t.includes("AS window_deferred")) return [OVEN_ROW];
    if (t.includes("FROM brot_due WHERE NOT is_test")) return [{ due: 0 }];
    if (t.includes("FROM brot_due d")) return [{ touch: 2, leads: 120 }];
    if (t.includes("WITH pick")) {
      const calls = t.includes("call_requests cr");
      return (calls ? over.calls : over.counter)?.(t) ?? [LEAD];
    }
    return [];
  };
}

describe("overview's guarded reads", () => {
  test("without the grants, nothing reads call_requests or brot_due, and the page parses", async () => {
    const { src, texts } = fake(answers({ calls: false, due: false }));
    const o = OverviewSchema.parse(await overview(src, null, new Date("2026-11-03T12:00:00Z")));
    expect(texts.filter((t) => /FROM call_requests|JOIN call_requests|FROM brot_due/.test(t))).toEqual([]);
    expect(o.oven).toMatchObject({ due: null, blocked: null, capToday: 2000, sentToday: 40 });
    expect(o.counter[0]).toMatchObject({ id: 7, replied: true, call: null });
  });

  test("with them, the counter carries the open call and the oven its queue", async () => {
    const row = { ...LEAD, call_id: 3, call_slot1: "2026-11-05T17:00:00Z", call_slot2: "2026-11-06T13:30:00Z" };
    const { src, texts } = fake(answers({ calls: true, due: true }, { calls: () => [row] }));
    const o = OverviewSchema.parse(await overview(src));
    expect(o.oven).toMatchObject({ due: 0, blocked: [{ touch: 2, leads: 120 }] });
    expect(o.counter[0].call).toMatchObject({ id: 3, slot1: "2026-11-05T17:00:00.000Z" });
    expect(texts.some((t) => t.includes("LEFT JOIN call_requests cr"))).toBe(true);
  });

  test("a failing probe reads as no grant, and a failing calls read falls back to the plain counter", async () => {
    const quiet = console.warn;
    console.warn = () => undefined;
    try {
      const a = fake(answers(new Error("permission denied")));
      expect(OverviewSchema.parse(await overview(a.src)).oven.due).toBeNull();
      const boom = () => {
        throw new Error("relation does not exist");
      };
      const b = fake(answers({ calls: true, due: false }, { calls: boom }));
      const o = OverviewSchema.parse(await overview(b.src));
      expect(o.counter[0]).toMatchObject({ id: 7, call: null });
      expect(b.texts.filter((t) => t.includes("WITH pick"))).toHaveLength(2);
    } finally {
      console.warn = quiet;
    }
  });
});
