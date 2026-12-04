/**
 * Purpose: the house opener holds a price item on gold to Brot's weekday window at the moment it opens, on every cluster (Sprint 56's fix
 *          round, red team L1 of the whole-family review). The schedule's schema already keeps an item's start and end inside the window, weekly
 *          (packages/sdk/src/schemas/house-schedule.ts), but an item open for a day or more is opened any time in between (a retry too), and the
 *          mainnet program has no window of its own until Sprint 57's lock. On the mainnet list's gold (`Metal.XAU/USD`) an opening that falls
 *          on a Saturday, past 20:00 UTC or within a minute of it (a landing delay) is skipped with its reason: nothing built or sent, no
 *          record, no alert; inside the window it opens; a feed the cluster's hours do not classify is left to the program (`FeedNotOnList`,
 *          alerted), not skipped quietly.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { feedsOf, type Cluster } from "@brot/sdk/read";

import { houseCycle } from "../src/house-open";
import { houseDir, item, opener } from "./kit/house-opener";

const dir = houseDir();
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const GOLD = feedsOf("mainnet").find(([, symbol]) => symbol.includes("XAU"))![0];
const utc = (day: number, hour: number, minute = 0, second = 0) =>
  BigInt(Date.UTC(2026, 11, day, hour, minute, second) / 1000); // December 2026: the 8th is a Tuesday, the 12th a Saturday
const WEEK = 604_800;

/** An opener whose schedule holds one weekly gold item from `startAt`, open `duration` seconds, with the chain's clock at `now`. */
async function goldAt(file: string, startAt: bigint, duration: number, now: bigint, cluster: Cluster = "mainnet") {
  const o = await opener(join(dir, file), [{ outcome: "landed" }]);
  const schedulePath = join(dir, `schedule-${file}`);
  const gold = { ...item, feed_id: GOLD, start_at: Number(startAt), every_secs: WEEK, duration_secs: duration };
  writeFileSync(schedulePath, JSON.stringify({ version: 1, items: [gold] }));
  o.setChain(now);
  return { ...o, ctx: { ...o.ctx, cluster, schedulePath } };
}

describe("the house opener and Brot's market hours", () => {
  test("gold inside the window opens on the mainnet list", async () => {
    const o = await goldAt("in.json", utc(8, 10), 7_200, utc(8, 11, 30));
    expect(await houseCycle(o.ctx)).toMatchObject({ due: 1, opened: 1, skipped: [] });
    expect(o.sent.length).toBe(1);
  });

  test("a Saturday, or the evening after 20:00 UTC, is skipped with its reason: nothing built, recorded or alerted", async () => {
    for (const [file, startAt, duration, now] of [
      ["sat.json", utc(11, 10), 3 * 86_400, utc(12, 11, 30)], // Friday 10:00 to Monday 10:00, opened on the Saturday
      ["late.json", utc(8, 10), 86_400, utc(8, 21)], // Tuesday 10:00 to Wednesday 10:00, opened at 21:00
    ] as const) {
      const o = await goldAt(file, startAt, duration, now);
      const report = await houseCycle(o.ctx);
      expect(report).toMatchObject({ due: 1, opened: 0, refused: 0, failed: 0 });
      expect(report.skipped.map((s) => s.name)).toEqual(["sol-daily"]);
      expect(report.skipped[0]!.reason).toContain("market hours");
      expect([o.sent.length, o.alerts.length, existsSync(join(dir, file))]).toEqual([0, 0, false]);
    }
  });

  test("the opening is checked a minute ahead: 19:58:30 UTC opens, 19:59:30 UTC is skipped", async () => {
    const early = await goldAt("m1.json", utc(8, 10), 86_400, utc(8, 19, 58, 30));
    expect(await houseCycle(early.ctx)).toMatchObject({ opened: 1, skipped: [] });
    const late = await goldAt("m2.json", utc(8, 10), 86_400, utc(8, 19, 59, 30));
    expect((await houseCycle(late.ctx)).skipped.length).toBe(1);
    expect(late.sent.length).toBe(0);
  });

  test("the devnet list's gold is held the same way", async () => {
    const devnetGold = feedsOf("devnet").find(([, symbol]) => symbol.includes("XAU"))![0];
    const o = await goldAt("dev.json", utc(11, 10), 3 * 86_400, utc(12, 11, 30), "devnet");
    writeFileSync(
      o.ctx.schedulePath,
      JSON.stringify({
        version: 1,
        items: [
          { ...item, feed_id: devnetGold, start_at: Number(utc(11, 10)), every_secs: WEEK, duration_secs: 3 * 86_400 },
        ],
      }),
    );
    expect((await houseCycle(o.ctx)).skipped.length).toBe(1);
  });

  test("a feed the cluster's hours do not classify is the program's to refuse, not a quiet skip", async () => {
    const o = await opener(join(dir, "unlisted.json"), [{ outcome: "landed" }]);
    o.setChain(utc(12, 11, 30)); // a Saturday; the kit's own feed is on no list
    const schedulePath = join(dir, "schedule-unlisted.json");
    writeFileSync(schedulePath, JSON.stringify({ version: 1, items: [{ ...item, start_at: Number(utc(12, 11)) }] }));
    expect(await houseCycle({ ...o.ctx, cluster: "mainnet", schedulePath })).toMatchObject({ opened: 1, skipped: [] });
  });
});
