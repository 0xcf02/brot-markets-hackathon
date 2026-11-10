/**
 * Purpose: the panel's door to the board (relay.ts) without a server: its refusals in order before the service is
 *          called, the paths it lets through, a call that reaches the service with the site's token and the wallet as
 *          the actor, the service's answer kept, its 401 turned into a 502 that names no token, an unreachable service,
 *          and the live stream passed through as a stream. From Q2: the parts' paths and DELETE, a file's bytes and name
 *          passed up as they are, and a download that keeps the service's Content-Disposition, nosniff and sandbox.
 *          From Q3: the notices' paths, the inbox's query checked on its way, and their writes kept to the panel's origin.
 *          Q4's paths are relay-q4.test.ts.
 * Version: 0.3.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02; Q3, 2026-11-02
 */
import { describe, expect, test } from "bun:test";

import type { AdminSettings } from "../access/settings";
import { knownPath, relay, type RelayDeps } from "./relay";

const WALLET = "4Evdawm5YNEhScXzocBmmVmaHtJti4tNa85xZrKfaWHn";
const TOKEN = "k".repeat(40);
const ID = "0f8c2a3e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const BRIOCHE = { url: "http://127.0.0.1:4310", token: TOKEN };
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://brot.markets", secure: true, basePath: "/dev0x", chain: "devnet" },
  ...{ indexer: null, bot: null, brioche: BRIOCHE, pretzel: null, vitrine: null, roles: new Map([[WALLET, "CTO"]]) },
  ledger: null,
};
const OWN = "https://brot.markets";

type Seen = { url: string; init: RequestInit };

function deps(over: Partial<RelayDeps> = {}, answer: () => Response = () => Response.json({ boards: [] })) {
  const seen: Seen[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return answer();
  }) as unknown as typeof fetch;
  const d: RelayDeps = {
    settings: () => S,
    session: async () => ({ wallet: WALLET, expiresAt: 2_000_000_000 }),
    fetcher,
    ...over,
  };
  return { d, seen };
}

const req = (path: string, method = "GET", origin = OWN, body?: unknown) =>
  new Request(`https://brot.markets/dev0x/admin/brioche/api/${path}`, {
    method,
    headers: { origin },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const errorOf = async (r: Response) => ((await r.json()) as { error: string }).error;

describe("the relay's refusals", () => {
  test("in order, and nothing reaches the service", async () => {
    const cases: [Partial<RelayDeps>, string, number, string][] = [
      [{ settings: () => null }, OWN, 503, "admin_off"],
      [{}, "https://evil.example", 403, "cross_origin"],
      [{ session: async () => null }, OWN, 401, "signed_out"],
      [{ settings: () => ({ ...S, brioche: null }) }, OWN, 503, "brioche_off"],
    ];
    for (const [over, origin, status, error] of cases) {
      const { d, seen } = deps(over);
      const r = await relay(req("boards", "POST", origin, { title: "x" }), ["boards"], d);
      expect([r.status, await errorOf(r)]).toEqual([status, error]);
      expect(seen.length).toBe(0);
    }
    const { d, seen } = deps();
    const r = await relay(req("x"), ["..", "internal", "x"], d);
    expect([r.status, await errorOf(r)]).toEqual([404, "not_found"]);
    expect(seen.length).toBe(0);
  });

  test("only the API's paths", () => {
    const good = ["members", "boards", `boards/${ID}`, `boards/${ID}/events`, `lists/${ID}/cards`, `cards/${ID}/move`];
    for (const p of good) expect(knownPath(p)).toBe(true);
    const bad = ["", "boards/1", `boards/${ID}/x`, `cards/${ID}/move/x`, "health", `labels/${ID.toUpperCase()}`];
    for (const p of bad) expect(knownPath(p)).toBe(false);
  });
});

describe("the relay's calls", () => {
  test("a write reaches the service with the token, the actor and the body", async () => {
    const { d, seen } = deps({}, () => Response.json({ id: ID }, { status: 201 }));
    const r = await relay(req(`lists/${ID}/cards`, "POST", OWN, { title: "a" }), ["lists", ID, "cards"], d);
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ id: ID });
    expect(seen[0].url).toBe(`http://127.0.0.1:4310/internal/brioche/lists/${ID}/cards`);
    const h = seen[0].init.headers as Record<string, string>;
    expect(h.authorization).toBe(`Bearer ${TOKEN}`);
    expect(h["x-brot-actor"]).toBe(WALLET);
    expect(seen[0].init.body).toBe(JSON.stringify({ title: "a" }));
  });

  test("the service's refusal is kept; its 401 and its silence become a 502 without the token", async () => {
    const stale = deps({}, () => Response.json({ error: "stale", current: {} }, { status: 409 }));
    const kept = await relay(req(`cards/${ID}`, "PATCH", OWN, { version: 1 }), ["cards", ID], stale.d);
    expect([kept.status, await errorOf(kept)]).toEqual([409, "stale"]);
    const refused = await relay(req("boards"), ["boards"], deps({}, () => new Response("no", { status: 401 })).d);
    const text = await refused.text();
    expect(refused.status).toBe(502);
    expect(text).toContain("brioche_refused");
    expect(text).not.toContain(TOKEN);
    const down = deps({}, () => {
      throw new TypeError("fetch failed");
    });
    const silent = await relay(req("boards"), ["boards"], down.d);
    expect([silent.status, await errorOf(silent)]).toEqual([502, "brioche_unreachable"]);
  });

  test("the archived boards and the live stream pass through", async () => {
    const sse = () => new Response("retry: 3000\n\n", { headers: { "content-type": "text/event-stream" } });
    const { d, seen } = deps({}, sse);
    await relay(req("boards?archived=1"), ["boards"], d);
    expect(seen[0].url.endsWith("/boards?archived=1")).toBe(true);
    const r = await relay(req(`boards/${ID}/events`), ["boards", ID, "events"], d);
    expect(r.headers.get("content-type")).toBe("text/event-stream");
    expect(r.headers.get("x-accel-buffering")).toBe("no");
    expect(await r.text()).toContain("retry: 3000");
  });
});

describe("the relay's Q2 paths and files", () => {
  test("the parts' paths pass, and others still do not", () => {
    const good = [`cards/${ID}/comments`, `comments/${ID}`, `checklists/${ID}/items`, `items/${ID}`, `files/${ID}`];
    const more = [`cards/${ID}/files`, `boards/${ID}/archive`, `cards/${ID}/activity`];
    for (const p of [...good, ...more]) expect(knownPath(p)).toBe(true);
    for (const p of [`files/${ID}/x`, `items/${ID}/move`, `cards/${ID}/secret`]) expect(knownPath(p)).toBe(false);
  });

  test("a DELETE carries its body, and an upload its bytes and name", async () => {
    const { d, seen } = deps({}, () => Response.json({ id: ID }));
    await relay(req(`cards/${ID}/links`, "DELETE", OWN, { to: ID }), ["cards", ID, "links"], d);
    expect([seen[0].init.method, seen[0].init.body]).toEqual(["DELETE", JSON.stringify({ to: ID })]);
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const up = new Request(`https://brot.markets/dev0x/admin/brioche/api/cards/${ID}/files`, {
      method: "POST",
      headers: { origin: OWN, "x-file-name": "capa%20nova.png" },
      body: bytes,
    });
    await relay(up, ["cards", ID, "files"], d);
    const h = seen[1].init.headers as Record<string, string>;
    expect([h["content-type"], h["x-file-name"]]).toEqual(["application/octet-stream", "capa%20nova.png"]);
    expect(new Uint8Array(seen[1].init.body as ArrayBuffer)).toEqual(bytes);
  });

  test("a download keeps the service's file headers", async () => {
    const file = () =>
      new Response("%PDF-1.7", {
        headers: {
          "content-type": "application/pdf",
          "content-disposition": 'attachment; filename="deck.pdf"',
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
        },
      });
    const r = await relay(req(`files/${ID}`), ["files", ID], deps({}, file).d);
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="deck.pdf"');
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect(r.headers.get("cache-control")).toBe("private, max-age=300");
  });
});

describe("the relay's Q3 paths (the notices)", () => {
  test("the notices' paths pass, and others near them do not", () => {
    const good = ["notices", "notices/count", "notices/read", `cards/${ID}/read`, "me/settings", "me/switches"];
    for (const p of [...good, "me/discord", "me/discord/code", "follows"]) expect(knownPath(p)).toBe(true);
    const bad = ["notices/1", "me", "me/x", "me/discord/link", `follows/${ID}`, "brioche-bot/link", "avisos/dm"];
    for (const p of bad) expect(knownPath(p)).toBe(false);
  });

  test("the inbox's filter and page pass, checked; nothing else of the query does", async () => {
    const { d, seen } = deps({}, () => Response.json({ notices: [], unread: 0 }));
    await relay(req("notices?unread=1&kind=mentioned&before=42&x=1"), ["notices"], d);
    expect(seen[0].url).toBe("http://127.0.0.1:4310/internal/brioche/notices?unread=1&kind=mentioned&before=42");
    await relay(req("notices?kind=Bad%20Kind&before=-1&unread=yes"), ["notices"], d);
    expect(seen[1].url.endsWith("/internal/brioche/notices")).toBe(true);
    await relay(req("notices/count?unread=1"), ["notices", "count"], d);
    expect(seen[2].url.endsWith("/notices/count")).toBe(true);
  });

  test("marking read and following are writes: same origin only, body passed", async () => {
    const { d, seen } = deps({}, () => Response.json({ unread: 0 }));
    const away = await relay(req("notices/read", "POST", "https://evil.example", { all: true }), ["notices", "read"], d);
    expect([away.status, await errorOf(away)]).toEqual([403, "cross_origin"]);
    expect(seen.length).toBe(0);
    await relay(req("follows", "POST", OWN, { kind: "board", id: ID, follow: true }), ["follows"], d);
    const body = JSON.stringify({ kind: "board", id: ID, follow: true });
    expect([seen[0].init.method, seen[0].init.body]).toEqual(["POST", body]);
  });
});
