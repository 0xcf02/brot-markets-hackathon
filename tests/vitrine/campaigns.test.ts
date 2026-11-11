/**
 * Purpose: Vitrine by campaign (services/vitrine/src/campaigns.ts, read.ts, http.ts, actions.ts) with a fake database:
 *          every read of an overview but the grants' probe takes the campaign as its first parameter, and every one
 *          that touches leads, sends, batches or events names mail_campaign (only the master switch and the guard stay
 *          global); a new campaign opens on a page of zeros; the default campaign, an unknown one (404) and a bad
 *          `?campaign=` (400); the list; a campaign's action through brot_panel_campaign, refused for a stopped
 *          campaign or the wrong state before the function runs; and Umami within the campaign's dates. The
 *          campaign's oven and stages are in campaign-oven.test.ts.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import { describe, expect, test } from "bun:test";

import { OverviewSchema } from "../../app/features/admin/vitrine/schemas";
import { CampaignsSchema } from "../../app/features/admin/vitrine/schemas-campaign";
import { handle, type HttpDeps } from "../../services/vitrine/src/http";
import { overview, type Sources } from "../../services/vitrine/src/read";

const TOKEN = "t".repeat(40);
const WALLET = "4EvdLkQh7mA1kT9rX2sPq8VbN3cZu6WyJfH5gD1aWHn";
const ACTOR = "CTO · 4Evd…aWHn";
const RAMP = { start: null, plan: {}, step: 100, max_touch1: 3000, max_total: 3000, batches_per_day: 13 };
const ROW = (over: Record<string, unknown> = {}) => ({
  id: 2,
  slug: "convite",
  name: "Convite",
  status: "draft",
  categories: [16, 17],
  max_touch: 3,
  ramp: RAMP,
  reason: null,
  started_at: null,
  stopped_at: null,
  ...over,
});

type Call = { text: string; params: unknown[] };
type More = (t: string) => unknown[] | undefined;
function fake(campaign: Record<string, unknown> | null, more: More = () => undefined) {
  const calls: Call[] = [];
  const db = {
    unsafe: async (text: string, params: unknown[] = []) => {
      calls.push({ text, params });
      const answer = more(text);
      if (answer) return answer;
      if (text.includes("FROM mail_campaigns c")) return campaign ? [campaign] : [];
      if (text.includes("has_table_privilege")) return [{ calls: true, due: true }];
      return [];
    },
  };
  return { db: db as unknown as Sources["db"], calls };
}

describe("an overview is one campaign's", () => {
  test("every read takes the campaign first, and names mail_campaign where it touches the campaign's rows", async () => {
    const { db, calls } = fake(ROW());
    await overview({ db, umami: null }, 2);
    const reads = calls.filter((c) => !c.text.includes("has_table_privilege"));
    expect(reads.length).toBeGreaterThanOrEqual(14);
    for (const c of reads) {
      expect(c.params[0]).toBe(2);
      expect(c.text).toContain("$1");
      if (/\b(leads|sends|batches|events|brot_due)\b/.test(c.text)) expect(c.text).toContain("mail_campaign");
    }
    const oven = reads.find((c) => c.text.includes("AS window_deferred"));
    expect(oven?.text).toContain("key = 'sending'");
    expect(oven?.text).not.toContain("key = 'ramp'");
  });

  test("a new campaign opens on a clean page: zeros, no queue to blame, no next batch", async () => {
    const { db } = fake(ROW(), (t) =>
      t.includes("AS window_deferred") ? [{ ramp: RAMP, today: "2026-11-07" }] : undefined,
    );
    const o = OverviewSchema.parse(await overview({ db, umami: null }, 2, new Date("2026-11-07T12:00:00Z")));
    expect(o.campaign).toMatchObject({ id: 2, status: "draft", categories: [16, 17], maxTouch: 3 });
    expect(o.conveyor.steps.every((s) => s.count === 0)).toBe(true);
    expect(o).toMatchObject({ stages: [], counter: [], feed: [], days: [] });
    expect(o.oven).toMatchObject({ sentToday: 0, capToday: 3000, nextBatchAt: null, lastBatchAt: null });
  });

  test("without a campaign, Vitrine picks its default; an unknown one is not there", async () => {
    const a = fake(ROW());
    await overview({ db: a.db, umami: null });
    const pick = a.calls.find((c) => c.text.includes("FROM mail_campaigns c"));
    expect(pick?.params).toEqual([null]);
    expect(pick?.text).toContain("ORDER BY (c.status = 'stopped'), c.id DESC");
    await expect(overview({ db: fake(null).db, umami: null }, 9)).rejects.toMatchObject({ status: 404 });
  });

  test("Umami counts within the campaign's dates, and nothing for one that never started", async () => {
    const umamiCalls: Call[] = [];
    const umamiDb = {
      unsafe: async (text: string, params: unknown[]) => {
        umamiCalls.push({ text, params });
        return [{ visits: 3 }];
      },
    };
    const umami = { db: umamiDb as unknown as Sources["db"], website: "w" };
    expect((await overview({ db: fake(ROW()).db, umami }, 2)).umami).toEqual({ pageviews: 0, visits: 0, known: 0 });
    expect(umamiCalls).toHaveLength(0);
    const ran = ROW({ status: "stopped", started_at: "2026-10-31T12:00:00Z", stopped_at: "2026-11-06T14:33:55Z" });
    expect((await overview({ db: fake(ran).db, umami }, 1)).umami?.visits).toBe(3);
    expect(umamiCalls[0].params).toEqual(["w", "2026-10-31T12:00:00.000Z", "2026-11-06T14:33:55.000Z"]);
  });
});

const req = (path: string, body?: unknown) =>
  new Request(`http://127.0.0.1:4320/internal/admin${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "x-brot-wallet": WALLET, "x-brot-actor": encodeURIComponent(ACTOR) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const deps = (db: Sources["db"]): HttpDeps => ({ sources: { db, umami: null }, n8n: null, token: TOKEN });

/** A campaign in state `s`, as the action's check and brot_panel_campaign answer it. */
const inState =
  (s: string): More =>
  (t) => {
    if (t.includes("SELECT status FROM")) return [{ status: s }];
    if (t.includes("brot_panel_campaign")) return [{ campaign: { id: 2, status: "running", reason: null } }];
    return undefined;
  };

describe("the campaign routes", () => {
  test("?campaign= must be an id; an unknown one is a 404 in words", async () => {
    const bad = await handle(req("/overview?campaign=abc"), deps(fake(ROW()).db));
    expect(bad.status).toBe(400);
    expect((await bad.json()).field).toBe("campaign");
    const gone = await handle(req("/overview?campaign=9"), deps(fake(null).db));
    expect(gone.status).toBe(404);
    expect((await gone.json()).message).toBe("Não há campanha 9.");
    expect((await handle(req("/overview?campaign=2"), deps(fake(ROW()).db))).status).toBe(200);
  });

  test("the list carries each campaign's quick totals, in the panel's shape", async () => {
    const one = { ...ROW({ id: 1, status: "stopped", categories: "{1,2,15}" }), leads: 9000, sent: 12000, replies: 15 };
    const { db } = fake(null, (t) => (t.includes("AS replies") ? [one, ROW()] : undefined));
    const list = CampaignsSchema.parse(await (await handle(req("/campaigns"), deps(db))).json());
    expect(list.campaigns[0]).toMatchObject({ id: 1, categories: [1, 2, 15], totals: { sent: 12000, replies: 15 } });
    expect(list.campaigns[1].ramp).toMatchObject({ start: null, step: 100, batchesPerDay: 13 });
  });

  test("start goes through brot_panel_campaign with the partner, typed for its signature", async () => {
    const { db, calls } = fake(null, inState("draft"));
    const res = await handle(req("/campaigns/2/action", { action: "start" }), deps(db));
    expect(await res.json()).toEqual({ action: "start", campaign: { id: 2, status: "running", reason: null } });
    const fn = calls.find((c) => c.text.includes("brot_panel_campaign"));
    expect(fn?.text).toContain("$1::smallint, $2::text, $3::text, $4::integer, $5::text");
    expect(fn?.params).toEqual([2, "start", null, null, ACTOR]);
  });

  test("a stopped campaign, the wrong state, a bad body or an unknown campaign never reach the function", async () => {
    const cases: [string, unknown, More, number][] = [
      ["/campaigns/1/action", { action: "resume" }, inState("stopped"), 409],
      ["/campaigns/2/action", { action: "pause", reason: "x" }, inState("draft"), 409],
      ["/campaigns/2/action", { action: "resume" }, inState("running"), 409],
      ["/campaigns/2/action", { action: "cap", cap: 6000 }, inState("running"), 400],
      ["/campaigns/2/action", { action: "stop" }, inState("running"), 400],
      ["/campaigns/7/action", { action: "start" }, () => [], 404],
      ["/campaigns/0/action", { action: "start" }, inState("draft"), 404],
    ];
    for (const [path, body, answer, code] of cases) {
      const { db, calls } = fake(null, answer);
      expect((await handle(req(path, body), deps(db))).status).toBe(code);
      expect(calls.filter((c) => c.text.includes("brot_panel_campaign"))).toHaveLength(0);
    }
  });

  test("a pause keeps its reason, a cap its number", async () => {
    const { db, calls } = fake(null, inState("running"));
    await handle(req("/campaigns/2/action", { action: "pause", reason: "  texto novo " }), deps(db));
    await handle(req("/campaigns/2/action", { action: "cap", cap: 500 }), deps(db));
    const fns = calls.filter((c) => c.text.includes("brot_panel_campaign")).map((c) => c.params);
    expect(fns).toEqual([
      [2, "pause", "texto novo", null, ACTOR],
      [2, "cap", null, 500, ACTOR],
    ]);
  });
});
