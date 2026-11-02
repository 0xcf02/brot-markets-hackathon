/**
 * Purpose: the routes under /admin/bot/ without a server: every refusal before the bot is called (panel off, another
 *          origin, no session, bot not configured, a path that names nothing, a body that does not match), then a
 *          write that reaches the bot with its token, its JSON and the actor URL-encoded, the bot's own refusals kept
 *          with their status and sentence, an unreachable or malformed bot as a 502 that names neither URL nor token,
 *          and the member search behind the session only.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { describe, expect, test } from "bun:test";

import type { AdminSettings } from "../access/settings";
import { handleMembers, handleWrite, type RouteDeps } from "./handlers";
import { SAMPLES } from "./test-samples";
import { WRITES } from "./writes";

const WALLET = "4Evdawm5YNEhScXzocBmmVmaHtJti4tNa85xZrKfaWHn";
const TOKEN = "b".repeat(40);
const BOT = { url: "http://127.0.0.1:4250", token: TOKEN };
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://brot.markets", secure: true, basePath: "/dev0x", chain: "devnet" },
  ...{ indexer: null, bot: BOT, brioche: null, roles: new Map([[WALLET, "CTO"]]) },
  ...{ indexer: null, bot: BOT, vitrine: null, roles: new Map([[WALLET, "CTO"]]) },
};

type Call = { url: string; init: RequestInit };

/** Deps with a fake bot that answers `status` and `body`, recording each call. */
function deps(over: Partial<RouteDeps> = {}, status = 200, body: unknown = SAMPLES.lockdown) {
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
  new Request("https://brot.markets/dev0x/admin/bot/lockdown", {
    method,
    headers: { origin, "content-type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

const errorOf = async (r: Response) => ((await r.json()) as { error: { code: string; field?: string } }).error;

describe("the refusals before the bot", () => {
  test("panel off, another origin, no session, bot not configured: nothing is sent", async () => {
    const cases: [Partial<RouteDeps>, string | undefined, number, string][] = [
      [{ settings: () => null }, undefined, 503, "admin_off"],
      [{}, "https://evil.example", 403, "cross_origin"],
      [{ session: async () => null }, undefined, 401, "signed_out"],
      [{ settings: () => ({ ...S, bot: null }) }, undefined, 503, "bot_off"],
    ];
    for (const [over, origin, status, code] of cases) {
      const { d, calls } = deps(over);
      const answer = await handleWrite(req({ on: true }, origin), WRITES.lockdown, d);
      expect([answer.status, (await errorOf(answer)).code]).toEqual([status, code]);
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(calls).toHaveLength(0);
    }
    const { d, calls } = deps();
    const noOrigin = new Request("https://brot.markets/dev0x/admin/bot/lockdown", { method: "POST", body: "{}" });
    expect((await handleWrite(noOrigin, WRITES.lockdown, d)).status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  test("an invalid body is a 400 naming its field; a path that names nothing is a 404", async () => {
    const { d, calls } = deps();
    for (const bad of [{ on: "yes" }, {}, "not json", { on: true, extra: 1 }]) {
      const answer = await handleWrite(req(bad), WRITES.lockdown, d);
      expect([answer.status, (await errorOf(answer)).code]).toEqual([400, "invalid"]);
    }
    const award = await handleWrite(req({ userId: "1", delta: 5, reason: "Good" }), WRITES.award, d);
    expect(await errorOf(award)).toMatchObject({ code: "invalid", field: "userId" });
    for (const spec of [WRITES.text("secret"), WRITES.rename("07"), WRITES.retry("x"), WRITES.remove("-1")])
      expect((await handleWrite(req({ title: "T", body: "B" }, undefined, spec.method), spec, d)).status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});

describe("a write that reaches the bot", () => {
  test("the bot's path, the token, the JSON and the actor URL-encoded", async () => {
    const { d, calls } = deps();
    const answer = await handleWrite(req({ on: true }), WRITES.lockdown, d);
    expect([answer.status, await answer.json()]).toEqual([200, { lockdown: true }]);
    const [{ url, init }] = calls;
    const headers = new Headers(init.headers);
    expect(url).toBe("http://127.0.0.1:4250/internal/admin/lockdown");
    expect([init.method, init.body]).toEqual(["POST", JSON.stringify({ on: true })]);
    expect(headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(headers.get("x-brot-actor")).toBe(encodeURIComponent("CTO · 4Evd…aWHn"));
    expect(headers.get("x-brot-actor")).toBe("CTO%20%C2%B7%204Evd%E2%80%A6aWHn");
  });

  test("a creation answers 201, a deletion 204, a team wallet without a role acts as Team", async () => {
    const made = deps({ roleOf: () => null }, 201, SAMPLES.inviteCreated);
    const invite = await handleWrite(req({ label: "Partner X" }), WRITES.invite, made.d);
    expect(invite.status).toBe(201);
    expect(new Headers(made.calls[0].init.headers).get("x-brot-actor")).toBe(encodeURIComponent("Team · 4Evd…aWHn"));
    const gone = deps({}, 204);
    const removed = await handleWrite(req(undefined, undefined, "DELETE"), WRITES.remove("7"), gone.d);
    expect([removed.status, gone.calls[0].url, gone.calls[0].init.method]).toEqual([
      204,
      "http://127.0.0.1:4250/internal/admin/meetings/7",
      "DELETE",
    ]);
  });

  test("the bot's refusals keep their status and sentence; a broken bot is a 502 without URL or token", async () => {
    const refused = deps({}, 409, { error: "conflict", message: "Invite tracking is off." });
    const r = await handleWrite(req({ label: "X" }), WRITES.invite, refused.d);
    expect([r.status, await r.json()]).toEqual([
      409,
      { error: { code: "bot_rejected", message: "Invite tracking is off." } },
    ]);
    const field = deps({}, 400, { error: "invalid", field: "gate.raidJoins", message: "Between 3 and 500." });
    const f = await handleWrite(req({ gate: { raidJoins: 1 } }, undefined, "PUT"), WRITES.settings, field.d);
    expect(await errorOf(f)).toMatchObject({ code: "bot_rejected", field: "gate.raidJoins" });
    const failing = [
      deps({ fetcher: (async () => Promise.reject(new TypeError("refused"))) as unknown as typeof fetch }),
      deps({}, 200, { lockdown: "maybe" }),
      deps({}, 401, {}),
    ];
    for (const { d } of failing) {
      const answer = await handleWrite(req({ on: false }), WRITES.lockdown, d);
      const text = await answer.text();
      expect(answer.status).toBe(502);
      expect(text).not.toContain("127.0.0.1");
      expect(text).not.toContain(TOKEN);
    }
  });
});

describe("the member search", () => {
  const search = (q: string) => new Request(`https://brot.markets/dev0x/admin/bot/members?q=${encodeURIComponent(q)}`);
  test("behind the session only; two letters at least; the query encoded for the bot", async () => {
    const out = deps({ session: async () => null });
    expect((await handleMembers(search("an"), out.d)).status).toBe(401);
    const { d, calls } = deps({}, 200, SAMPLES.members);
    expect(await (await handleMembers(search("a"), d)).json()).toEqual({ members: [] });
    const found = await handleMembers(search("an a"), d);
    expect(await found.json()).toEqual(SAMPLES.members);
    expect(calls.map((c) => c.url)).toEqual(["http://127.0.0.1:4250/internal/admin/members?q=an%20a"]);
  });
});
