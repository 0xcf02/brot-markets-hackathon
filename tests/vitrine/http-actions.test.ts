/**
 * Purpose: Vitrine's door and actions (services/vitrine/src/http.ts, actions.ts, config.ts) with a fake database and a
 *          fake n8n: the token and the partner are required, a bad body is refused with its field, each action calls
 *          its one function with the partner as the actor, the Croissant goes through n8n as "panel" and is recorded
 *          only when it changed something, and the settings refuse a non-loopback n8n or a short token.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { describe, expect, test } from "bun:test";

import { parseConfig } from "../../services/vitrine/src/config";
import { handle, type HttpDeps } from "../../services/vitrine/src/http";

const TOKEN = "t".repeat(40);
const WALLET = "4EvdLkQh7mA1kT9rX2sPq8VbN3cZu6WyJfH5gD1aWHn";

type Call = { text: string; params: unknown[] };
function fakeDb(answer: (text: string) => unknown[] = () => [{}]) {
  const calls: Call[] = [];
  const db = {
    unsafe: async (text: string, params: unknown[] = []) => {
      calls.push({ text, params });
      return answer(text);
    },
  };
  return { db: db as unknown as HttpDeps["sources"]["db"], calls };
}

function deps(over: Partial<HttpDeps> = {}, answer?: (t: string) => unknown[]) {
  const f = fakeDb(answer);
  const d: HttpDeps = {
    sources: { db: f.db, umami: null },
    n8n: null,
    token: TOKEN,
    read: async () => ({ ok: 1 }) as never,
    ...over,
  };
  return { d, calls: f.calls };
}

const req = (
  path: string,
  init: { method?: string; body?: unknown; token?: string | null; wallet?: string | null } = {},
) =>
  new Request(`http://127.0.0.1:4320${path}`, {
    method: init.method ?? "GET",
    headers: {
      ...(init.token === null ? {} : { authorization: `Bearer ${init.token ?? TOKEN}` }),
      ...(init.wallet === null ? {} : { "x-brot-wallet": init.wallet ?? WALLET }),
      "x-brot-actor": encodeURIComponent("CTO · 4Evd…aWHn"),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

describe("the door", () => {
  test("health is open, the rest needs the token and the partner", async () => {
    const { d } = deps();
    expect((await handle(req("/healthz", { token: null }), d)).status).toBe(200);
    expect((await handle(req("/internal/admin/overview", { token: "wrong" }), d)).status).toBe(401);
    expect((await handle(req("/internal/admin/overview", { wallet: null }), d)).status).toBe(400);
    expect(await (await handle(req("/internal/admin/overview"), d)).json()).toEqual({ ok: 1 });
  });

  test("an unknown route is a 404", async () => {
    expect((await handle(req("/internal/admin/leads/1/delete", { method: "POST", body: {} }), deps().d)).status).toBe(
      404,
    );
  });
});

describe("the oven", () => {
  test("a pause calls brot_panel_oven with the reason and the partner", async () => {
    const { d, calls } = deps({}, () => [{ sending: { paused: true } }]);
    const res = await handle(
      req("/internal/admin/oven", { method: "POST", body: { action: "pause", reason: " too many bounces " } }),
      d,
    );
    expect(res.status).toBe(200);
    expect(calls[0].text).toContain("brot_panel_oven");
    expect(calls[0].params).toEqual(["pause", "too many bounces", null, "CTO · 4Evd…aWHn"]);
  });

  test("a cap out of range is refused with its field", async () => {
    const res = await handle(
      req("/internal/admin/oven", { method: "POST", body: { action: "cap", cap: 99999 } }),
      deps().d,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe("cap");
  });
});

describe("a lead's stage", () => {
  test("only in conversation, won or lost", async () => {
    const res = await handle(
      req("/internal/admin/leads/12/stage", { method: "POST", body: { stage: "hot" } }),
      deps().d,
    );
    expect(res.status).toBe(400);
  });

  test("a lead that is gone is a 404", async () => {
    const { d } = deps({}, () => [{ stage: null }]);
    expect(
      (await handle(req("/internal/admin/leads/12/stage", { method: "POST", body: { stage: "call" } }), d)).status,
    ).toBe(404);
  });
});

describe("the Croissant", () => {
  test("without n8n the panel cannot decide", async () => {
    const res = await handle(
      req("/internal/admin/croissant/3", { method: "POST", body: { decision: "approve" } }),
      deps().d,
    );
    expect(res.status).toBe(503);
  });

  test("goes through n8n as the panel and is recorded only when it changed", async () => {
    const sent: unknown[] = [];
    const fetcher = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ changed: true, status: "approved", decided_by: "CTO · 4Evd…aWHn" });
    }) as unknown as typeof fetch;
    const { d, calls } = deps({ n8n: { base: "http://127.0.0.1:4240/webhook", secret: "s", fetcher } });
    const res = await handle(req("/internal/admin/croissant/3", { method: "POST", body: { decision: "approve" } }), d);
    expect(await res.json()).toMatchObject({ changed: true, status: "approved" });
    expect(sent[0]).toMatchObject({ action: "decide", request_id: 3, decision: "approve", via: "panel" });
    expect(calls.filter((c) => c.text.includes("brot_panel_log"))).toHaveLength(1);
  });
});

describe("settings", () => {
  const base = { VITRINE_DATABASE_URL: "postgres://vitrine:x@172.21.0.2:5432/brot", VITRINE_TOKEN: TOKEN };

  test("start with the database and the token", () => {
    expect(parseConfig(base)).toMatchObject({ port: 4320, umami: null, n8n: null });
  });

  test("refuse a short token, a public n8n and a bad Umami site", () => {
    expect(parseConfig({ ...base, VITRINE_TOKEN: "short" })).toHaveProperty("off");
    expect(
      parseConfig({ ...base, N8N_WEBHOOK_BASE: "https://n8n.example.com", N8N_WEBHOOK_SECRET: "s" }),
    ).toHaveProperty("off");
    expect(
      parseConfig({ ...base, VITRINE_UMAMI_URL: "postgres://u@h/umami", VITRINE_UMAMI_WEBSITE: "nope" }),
    ).toHaveProperty("off");
  });
});
