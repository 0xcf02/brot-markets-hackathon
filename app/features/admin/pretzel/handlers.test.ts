/**
 * Purpose: the routes under /admin/pretzel-api/ without a server: every refusal before Pretzel is called (panel off,
 *          another origin, no session, Pretzel not configured, an id that names nothing, a body that does not match),
 *          then a write that reaches Pretzel with its token, the partner's wallet, role and actor (URL-encoded), and the
 *          key in the body only; Pretzel's refusals kept with their status, sentence and field; an unreachable Pretzel
 *          a 502 that names neither URL nor token.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { describe, expect, test } from "bun:test";

import type { AdminSettings } from "../access/settings";
import { handlePretzelWrite, type RouteDeps } from "./handlers";
import { WRITES } from "./writes";

const WALLET = "4Evdawm5YNEhScXzocBmmVmaHtJti4tNa85xZrKfaWHn";
const TOKEN = "p".repeat(40);
const PRETZEL = { url: "http://127.0.0.1:4300", token: TOKEN };
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://brot.markets", secure: true, basePath: "/dev0x", chain: "devnet" },
  ...{ indexer: null, bot: null, brioche: null, pretzel: PRETZEL, vitrine: null, roles: new Map([[WALLET, "CEO"]]) },
  ledger: null,
};
const KEY = ["example", "provider", "key", "0123456789"].join("-");
const ADD = { provider: "openai", label: "Lucas images", key: KEY, budget: 50 };

type Call = { url: string; init: RequestInit };
type Refusal = { error: { code: string; field?: string; message: string } };

function deps(over: Partial<RouteDeps> = {}, status = 201, body: unknown = { id: 7 }) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return status === 204 ? new Response(null, { status }) : Response.json(body, { status });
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

const req = (body: unknown, origin = "https://brot.markets", method = "POST") =>
  new Request("https://brot.markets/dev0x/admin/pretzel-api/connections", {
    method,
    headers: { origin, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const errorOf = async (r: Response) => ((await r.json()) as Refusal).error;

describe("the refusals before Pretzel", () => {
  test("panel off, another origin, no session, Pretzel not configured: nothing is sent", async () => {
    const cases: [Partial<RouteDeps>, string | undefined, number, string][] = [
      [{ settings: () => null }, undefined, 503, "admin_off"],
      [{}, "https://evil.example", 403, "cross_origin"],
      [{ session: async () => null }, undefined, 401, "signed_out"],
      [{ settings: () => ({ ...S, pretzel: null }) }, undefined, 503, "pretzel_off"],
    ];
    for (const [over, origin, status, code] of cases) {
      const { d, calls } = deps(over);
      const answer = await handlePretzelWrite(req(ADD, origin), WRITES.add, d);
      expect([answer.status, (await errorOf(answer)).code]).toEqual([status, code]);
      expect(calls).toHaveLength(0);
    }
  });
  test("a bad body is a 400 naming its field; an id that is not a number is a 404", async () => {
    const { d, calls } = deps();
    const short = await handlePretzelWrite(req({ ...ADD, key: "short" }), WRITES.add, d);
    expect([short.status, (await errorOf(short)).field]).toEqual([400, "key"]);
    expect((await handlePretzelWrite(req({ ...ADD, admin: true }), WRITES.add, d)).status).toBe(400);
    expect((await handlePretzelWrite(req({}, undefined, "PATCH"), WRITES.change("7"), d)).status).toBe(400);
    const odd = await handlePretzelWrite(req({ status: "paused" }, undefined, "PATCH"), WRITES.change("../x"), d);
    expect(odd.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe("what reaches Pretzel", () => {
  test("the token, the partner and the key in the body only", async () => {
    const { d, calls } = deps();
    const answer = await handlePretzelWrite(req(ADD), WRITES.add, d);
    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual({ id: 7 });
    expect(calls[0].url).toBe("http://127.0.0.1:4300/internal/admin/connections");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(headers["x-brot-wallet"]).toBe(WALLET);
    expect(headers["x-brot-role"]).toBe("CEO");
    expect(decodeURIComponent(headers["x-brot-actor"])).toBe("CEO · 4Evd…aWHn");
    expect(JSON.stringify(headers)).not.toContain(KEY);
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ key: KEY, provider: "openai" });
  });
  test("a revoke is a 204; a refusal keeps its status, sentence and field", async () => {
    const gone = deps({}, 204);
    const revoked = await handlePretzelWrite(req(undefined, undefined, "DELETE"), WRITES.revoke("7"), gone.d);
    expect(revoked.status).toBe(204);
    const refused = deps({}, 400, { error: "refused", message: "The key did not pass.", field: "key" });
    const answer = await handlePretzelWrite(req(ADD), WRITES.add, refused.d);
    expect(answer.status).toBe(400);
    expect(await errorOf(answer)).toEqual({ code: "pretzel_rejected", message: "The key did not pass.", field: "key" });
    const mine = deps({}, 403, { error: "refused", message: "Only its owner may change this connection." });
    const pause = await handlePretzelWrite(req({ status: "paused" }, undefined, "PATCH"), WRITES.change("7"), mine.d);
    expect(pause.status).toBe(403);
  });
  test("an unreachable Pretzel is a 502 naming neither URL nor token", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const { d } = deps({ fetcher: down });
    const answer = await handlePretzelWrite(req(ADD), WRITES.add, d);
    const text = JSON.stringify(await answer.json());
    expect(answer.status).toBe(502);
    expect(text).not.toContain("4300");
    expect(text).not.toContain(TOKEN);
  });
});
