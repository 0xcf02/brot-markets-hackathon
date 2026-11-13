/**
 * Purpose: a price account's recorded updates for the site's live chart (2026-11-13), through the read route
 *          `/api/v1/feeds/:account/history`: the range ends at the later of the indexer's chain time and the last
 *          update (a chain time hours behind the account does not cut the line), keeps the last update of each of 400
 *          slices, oldest first, prices as strings in the feed's exponent; an account never recorded has no points,
 *          and a bad range, parameter or address is a JSON 400.
 *          Filter: `bun test services/indexer -t "a price account's history"`.
 * Version: 0.1.1 (the lagging chain time; 0.1.0, the route)
 * Sprint:  outside the roadmap, 2026-11-13
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { feedHistory, MAX_POINTS, RANGES } from "../src/api/feed-history";
import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";

const FEED = "Stake11111111111111111111111111111111111111";
const OTHER = "SysvarC1ock11111111111111111111111111111111";
const END = 1_800_000_000;

const dir = mkdtempSync(join(tmpdir(), "brot-indexer-feed-history-"));
const store = openStore(join(dir, "index.sqlite"));
afterAll(() => {
  store.db.close();
  rmSync(dir, { recursive: true, force: true });
});
const add = (account: string, t: number, price: string, exponent = -8) =>
  store.db.query("INSERT INTO feed_history VALUES (?, ?, ?, '1000', ?, 1)").run(account, t, price, exponent);

// Every 30 s over the last 8 days: 23,040 updates, more than any range keeps.
for (let t = END - 8 * 86_400 + 30; t <= END; t += 30) add(FEED, t, String(7_000_000_000 + (t % 997)));
add(OTHER, END - 10, "100");

const get = async (path: string) => {
  const answer = handle(store, new Request(`http://indexer${path}`), { corsOrigin: "*" });
  return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
};

describe("a price account's history", () => {
  test("each range ends at the last update, oldest first, at most 400 points, each a slice's last", async () => {
    for (const range of ["24h", "7d", "30d"] as const) {
      const { status, body } = await get(`/api/v1/feeds/${FEED}/history?range=${range}`);
      expect(status).toBe(200);
      const points = body.points as [number, string][];
      expect([body.account, body.range, body.to, body.from, body.exponent]).toEqual([
        FEED,
        range,
        END,
        END - RANGES[range],
        -8,
      ]);
      expect(points.length).toBeLessThanOrEqual(MAX_POINTS);
      expect(points.at(-1)![0]).toBe(END);
      expect(points.every(([t], i) => i === 0 || t > points[i - 1][0])).toBe(true);
      expect(points.every(([t]) => t > END - RANGES[range])).toBe(true);
      expect(points.every(([, p]) => typeof p === "string" && /^\d+$/.test(p))).toBe(true);
    }
    // 30 days ask for more than was recorded: the 8 days there are, in 400 slices of 6,480 s.
    const month = (await get(`/api/v1/feeds/${FEED}/history?range=30d`)).body.points as unknown[];
    expect(month.length).toBe(Math.ceil((8 * 86_400) / (RANGES["30d"] / MAX_POINTS)));
  });

  test("a chain time hours behind the account does not cut the line; one ahead of it ends the range", () => {
    // v5, 2026-11-13: no program event for ten hours, the account recorded all along.
    const lagging = feedHistory(store, FEED, "24h", END - 36_000);
    expect([lagging.to, lagging.points.at(-1)![0]]).toEqual([END, END]);
    const ahead = feedHistory(store, FEED, "24h", END + 600);
    expect([ahead.to, ahead.from, ahead.points.at(-1)![0]]).toEqual([END + 600, END + 600 - RANGES["24h"], END]);
  });

  test("7 days by default; an account never recorded has no points", async () => {
    expect((await get(`/api/v1/feeds/${FEED}/history`)).body.range).toBe("7d");
    const none = await get(`/api/v1/feeds/Vote111111111111111111111111111111111111111/history`);
    expect([none.status, none.body.points, none.body.exponent]).toEqual([200, [], null]);
  });

  test("a bad range, an unknown parameter or a bad address is a JSON 400", async () => {
    for (const path of [
      `/api/v1/feeds/${FEED}/history?range=1y`,
      `/api/v1/feeds/${FEED}/history?from=0`,
      "/api/v1/feeds/not-an-address/history",
    ]) {
      const { status, body } = await get(path);
      expect(status).toBe(400);
      expect(body.error).toBeDefined();
    }
  });
});
