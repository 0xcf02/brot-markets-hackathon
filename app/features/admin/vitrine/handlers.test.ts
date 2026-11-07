/**
 * Purpose: the routes under /admin/vitrine-api/ without a server: every refusal before Vitrine is called (panel off,
 *          another origin, no session, Vitrine not configured, a malformed id, a body that does not match), then a
 *          write that reaches Vitrine with its token, the wallet and the actor URL-encoded, Vitrine's own refusals kept
 *          with their status and sentence, and an unreachable service as a 502 that names neither URL nor token.
 *          And a campaign's action: its path from a smallint id only, its body (a pause needs a reason, a cap is 0
 *          to 5,000), and Vitrine's 409 for a stopped campaign kept with its sentence.
 * Version: 0.2.0 (2026-11-07: a campaign's action; 0.1.0, Vitrine)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import { describe, expect, test } from "bun:test";

import type { AdminSettings } from "../access/settings";
import { handleVitrineWrite, WRITES, type RouteDeps } from "./handlers";

const WALLET = "4Evdawm5YNEhScXzocBmmVmaHtJti4tNa85xZrKfaWHn";
const TOKEN = "v".repeat(40);
const VITRINE = { url: "http://127.0.0.1:4320", token: TOKEN };
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://brot.markets", secure: true, basePath: "/dev0x", chain: "devnet" },
  ...{ indexer: null, bot: null, brioche: null, pretzel: null, vitrine: VITRINE, roles: new Map([[WALLET, "CTO"]]) },
  ledger: null,
};

type Call = { url: string; init: RequestInit };

function deps(over: Partial<RouteDeps> = {}, status = 200, body: unknown = { stage: "call" }) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Response.json(body, { status });
  }) as unknown as typeof fetch;
  const d: RouteDeps = {
    settings: () => S,
    session: async () => ({ wallet: WALLET, expiresAt: 2_000_000_000 }),
    roleOf: (w) => S.roles.get(w) ?? null,
    fetcher,
    ...over,
  };
  return { d, calls };
}

const req = (body: unknown, origin = "https://brot.markets") =>
  new Request("https://brot.markets/dev0x/admin/vitrine-api/leads/7/stage", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const errorOf = async (r: Response) =>
  ((await r.json()) as { error: { code: string; message: string; field?: string } }).error;

describe("the refusals before Vitrine", () => {
  test("panel off, another origin, no session, Vitrine not configured, a bad id, a bad body", async () => {
    const cases: [Partial<RouteDeps>, string | undefined, string, unknown, number, string][] = [
      [{ settings: () => null }, undefined, "7", { stage: "call" }, 503, "admin_off"],
      [{}, "https://evil.example", "7", { stage: "call" }, 403, "cross_origin"],
      [{ session: async () => null }, undefined, "7", { stage: "call" }, 401, "signed_out"],
      [{ settings: () => ({ ...S, vitrine: null }) }, undefined, "7", { stage: "call" }, 503, "vitrine_off"],
      [{}, undefined, "07", { stage: "call" }, 404, "not_found"],
      [{}, undefined, "7", { stage: "hot" }, 400, "invalid"],
    ];
    for (const [over, origin, id, body, status, code] of cases) {
      const { d, calls } = deps(over);
      const res = await handleVitrineWrite(req(body, origin), WRITES.stage(id), d);
      expect(res.status).toBe(status);
      expect((await errorOf(res)).code).toBe(code);
      expect(calls).toHaveLength(0);
    }
  });
});

describe("a campaign's action", () => {
  test("a bad id or body never reaches Vitrine", async () => {
    const cases: [string, unknown, number][] = [
      ["0", { action: "start" }, 404],
      ["40000", { action: "start" }, 404],
      ["2", { action: "stop" }, 400],
      ["2", { action: "pause", reason: "  " }, 400],
      ["2", { action: "cap", cap: 5001 }, 400],
    ];
    for (const [id, body, status] of cases) {
      const { d, calls } = deps();
      expect((await handleVitrineWrite(req(body), WRITES.campaign(id), d)).status).toBe(status);
      expect(calls).toHaveLength(0);
    }
  });

  test("reaches Vitrine's campaign route, and its 409 for a stopped one keeps its sentence", async () => {
    const answer = { action: "start", campaign: { id: 2, status: "running", reason: null } };
    const ok = deps({}, 200, answer);
    const res = await handleVitrineWrite(req({ action: "start" }), WRITES.campaign("2"), ok.d);
    expect(await res.json()).toEqual(answer);
    expect(ok.calls[0].url).toBe("http://127.0.0.1:4320/internal/admin/campaigns/2/action");
    const stopped = deps({}, 409, { error: "refused", message: "Esta campanha está encerrada." });
    const no = await handleVitrineWrite(req({ action: "resume" }), WRITES.campaign("1"), stopped.d);
    expect(no.status).toBe(409);
    expect(await errorOf(no)).toMatchObject({ code: "vitrine_rejected", message: "Esta campanha está encerrada." });
  });
});

describe("a write that reaches Vitrine", () => {
  test("carries the token, the wallet and the actor, and answers Vitrine's JSON", async () => {
    const { d, calls } = deps();
    const res = await handleVitrineWrite(req({ stage: "call" }), WRITES.stage("7"), d);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stage: "call" });
    expect(calls[0].url).toBe("http://127.0.0.1:4320/internal/admin/leads/7/stage");
    const h = calls[0].init.headers as Record<string, string>;
    expect(h.authorization).toBe(`Bearer ${TOKEN}`);
    expect(h["x-brot-wallet"]).toBe(WALLET);
    expect(decodeURIComponent(h["x-brot-actor"])).toBe("CTO · 4Evd…aWHn");
  });

  test("Vitrine's refusal keeps its status and sentence", async () => {
    const { d } = deps({}, 503, { error: "refused", message: "The panel cannot reach n8n." });
    const res = await handleVitrineWrite(req({ decision: "approve" }), WRITES.croissant("3"), d);
    expect(res.status).toBe(503);
    expect(await errorOf(res)).toMatchObject({ code: "vitrine_rejected", message: "The panel cannot reach n8n." });
  });

  test("an unreachable Vitrine is a 502 that names neither URL nor token", async () => {
    const fetcher = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const res = await handleVitrineWrite(req({ action: "resume" }), WRITES.oven(), deps({ fetcher }).d);
    expect(res.status).toBe(502);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("4320");
    expect(text).not.toContain(TOKEN);
  });
});
