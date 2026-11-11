/**
 * Purpose: the save route without a server: every refusal before the store is touched (panel off, another origin, no
 *          session, a body that does not match, with its field), then a week stored with the partner's role (or a
 *          short address, never a name) and the time, and a store that is off or failing said in words, never with
 *          its path. And the store itself on a temporary folder: empty when missing, the same week replaced, kept in
 *          order, a broken file refused rather than emptied.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { describe, expect, mock, test } from "bun:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { AdminSettings } from "../access/settings";
import { handleSaveWeek, savedByOf, type BuildLogDeps } from "./handlers";
import type { StoredWeek, WeekInput } from "./schemas";

mock.module("server-only", () => ({}));
const { logDir, readLog, saveWeek } = await import("./store");

const WALLET = "4Evdawm5YNEhScXzocBmmVmaHtJti4tNa85xZrKfaWHn";
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://v5.brot.markets", secure: true, basePath: "", chain: "devnet" },
  ...{ indexer: null, bot: null, brioche: null, pretzel: null, vitrine: null, ledger: null },
  roles: new Map([[WALLET, "CTO"]]),
};

const WEEK: WeekInput = {
  week: 1,
  starts: "2026-11-02",
  bakers: 12,
  campaigns: 5,
  partners: { talking: 4, confirmed: 1 },
  community: { discord: 300, x: 120, waitlist: 80 },
  bugsFixed: 3,
  releases: ["Wallet verify on Discord"],
  bugs: ["Wallet reconnect after reload"],
};

const post = (body: unknown, origin = S.origin) =>
  new Request("https://v5.brot.markets/admin/build-log-api/weeks", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

function deps(over: Partial<BuildLogDeps> = {}) {
  const saved: StoredWeek[] = [];
  const d: BuildLogDeps = {
    settings: () => S,
    session: async () => ({ wallet: WALLET, expiresAt: 2_000_000_000 }),
    roleOf: (w) => S.roles.get(w) ?? null,
    save: async (w) => {
      saved.push(w);
      return { ok: true, weeks: saved };
    },
    now: () => new Date("2026-11-06T18:00:00.000Z"),
    ...over,
  };
  return { d, saved };
}

const code = async (r: Response) => ((await r.json()) as { error: { code: string; field?: string } }).error;

describe("the save route", () => {
  test("refuses before the store: off, another origin, signed out, a bad body", async () => {
    const { d, saved } = deps();
    expect((await handleSaveWeek(post(WEEK), { ...d, settings: () => null })).status).toBe(503);
    expect((await handleSaveWeek(post(WEEK, "https://evil.example"), d)).status).toBe(403);
    expect((await handleSaveWeek(post(WEEK), { ...d, session: async () => null })).status).toBe(401);
    const bad = await handleSaveWeek(post({ ...WEEK, bugs: [] }), d);
    expect(bad.status).toBe(400);
    expect(await code(bad)).toMatchObject({ code: "invalid", field: "bugs" });
    expect(saved).toEqual([]);
  });

  test("stores the week with the role and the time", async () => {
    const { d, saved } = deps();
    const answer = await handleSaveWeek(post(WEEK), d);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(saved).toEqual([{ ...WEEK, savedAt: "2026-11-06T18:00:00.000Z", savedBy: "CTO" }]);
    expect(savedByOf(WALLET, null)).toBe("4Evd…aWHn");
  });

  test("a store that is off or throws is a 503 in words", async () => {
    const off = deps({ save: async () => ({ ok: false, reason: "not_configured" }) }).d;
    expect(await code(await handleSaveWeek(post(WEEK), off))).toMatchObject({ code: "store_off" });
    const down = deps({ save: async () => Promise.reject(new Error("EACCES /var/lib/x")) }).d;
    const answer = await handleSaveWeek(post(WEEK), down);
    expect(answer.status).toBe(503);
    expect(JSON.stringify(await answer.json())).not.toContain("/var/lib");
  });
});

describe("the store", () => {
  const stored = (w: Partial<StoredWeek>): StoredWeek => ({ ...WEEK, savedAt: "t", savedBy: "CTO", ...w });

  test("its folder: set, the unit's state dir, a temp one outside production, none in production", () => {
    expect(logDir({ BUILD_LOG_DIR: "/a" })).toBe("/a");
    expect(logDir({ STATE_DIRECTORY: "/var/lib/brot-v5-site" })).toBe("/var/lib/brot-v5-site");
    expect(logDir({ NODE_ENV: "production" })).toBeNull();
    expect(logDir({})).toContain("brot-build-log");
  });

  test("empty when missing; a week saved again replaces itself; kept in order", async () => {
    const dir = await mkdtemp(join(tmpdir(), "build-log-test-"));
    expect(await readLog(dir)).toEqual({ ok: true, weeks: [] });
    await saveWeek(stored({ week: 2 }), dir);
    await saveWeek(stored({ week: 1 }), dir);
    const again = await saveWeek(stored({ week: 2, bakers: 99 }), dir);
    expect(again.ok && again.weeks.map((w) => [w.week, w.bakers])).toEqual([
      [1, 12],
      [2, 99],
    ]);
    expect(JSON.parse(await readFile(join(dir, "weeks.json"), "utf8")).version).toBe(1);
  });

  test("a broken file is refused, never emptied by a save", async () => {
    const dir = await mkdtemp(join(tmpdir(), "build-log-test-"));
    await writeFile(join(dir, "weeks.json"), "{ not json");
    expect(await readLog(dir)).toEqual({ ok: false, reason: "unreadable" });
    expect(await saveWeek(stored({}), dir)).toEqual({ ok: false, reason: "unreadable" });
    expect(await readFile(join(dir, "weeks.json"), "utf8")).toBe("{ not json");
  });
});
