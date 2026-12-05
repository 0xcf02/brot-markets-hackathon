/**
 * Purpose: a race's alerts before the book closes (Sprint 51 fix round, lane qs; red team H3, L1, L3): a later touch in the book with
 *          the service failing under 30 minutes unread alerts when the read has been stuck five minutes and at 6 h, 1 h, 10 min and
 *          1 min before the close; a second outage on the same race alerts again; a subject on a feed the build does not record
 *          alerts at once; the frontier and the holes survive a restart through the state file. Split from race-holes.test.ts.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROGRAM_ID } from "@brot/sdk/read";

import { getCakeRecordInstruction } from "../../../packages/sdk/src/idl/generated/instructions";
import { HermesRefused } from "../src/pyth-hermes";
import { touchTasks } from "../src/race-duty";
import { loadRaceState, saveRaceState, scanOf } from "../src/race-state";
import { hermesBlobs, hermesOf, hex, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
const META = { program: "program", cluster: "devnet" };
const at = (t: Awaited<ReturnType<typeof taskOf>>, now: bigint, ms = Date.now()) => {
  (t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = now;
  t.task.nowMs = ms;
  return touchTasks(t.task);
};
const alertsOf = (t: Awaited<ReturnType<typeof taskOf>>) => t.alerts.filter((a) => a.startsWith("race_scan_behind"));

describe("an alert before the book closes", () => {
  const BOOK = OPEN + 20n * M + 43_200n;
  const later = () => race({ touches: { 0: OPEN + 20n * M }, bookClosesAt: BOOK, touchPrice: 9_000n });

  test("a later touch in the book, the service failing, under 30 minutes unread: alerted when stuck and at every mark", async () => {
    const { client } = hermesOf(
      () => 1n,
      () => new HermesRefused(503, false),
    );
    const t = await taskOf(later(), OPEN + 25n * M, client);
    await at(t, OPEN + 25n * M);
    expect(alertsOf(t)).toEqual([]); // one failed read is not yet an outage
    await at(t, OPEN + 25n * M + 300n);
    // The read is stuck, and a later touch by another hand is in the book with minutes before it unread: both, at once.
    expect(alertsOf(t)).toEqual([
      `race_scan_behind:${t.cakeAt}:stuck:${OPEN + 25n * M}:${BOOK}:0`,
      `race_scan_behind:${t.cakeAt}:foreign:${BOOK}:${OPEN + 20n * M}`,
    ]);
    for (const [left, mark] of [
      [21_000n, 21_600],
      [3_000n, 3_600],
      [500n, 600],
      [30n, 60],
    ] as const) {
      await at(t, BOOK - left);
      expect(alertsOf(t)).toContain(`race_scan_behind:${t.cakeAt}:closing:${BOOK}:${mark}`);
    }
    const last = t.details.filter((d) => d.stage === "closing").pop()!;
    expect([last.unreadMinutes, last.bookClosesAt, last.reviewEndsAt, last.runbook]).toEqual([
      21,
      Number(BOOK),
      Number(BOOK + 43_200n),
      "race-scan-behind",
    ]);
  });

  test("a second outage on the same race alerts again", async () => {
    let mode: "all" | "late" = "all";
    const cake = race({ touches: { 0: OPEN + 90n * M }, bookClosesAt: BOOK, touchPrice: 9_000n });
    const fail = (m: bigint) => (mode === "all" || m >= OPEN + 50n * M ? new HermesRefused(503, false) : null);
    const { client } = hermesOf(() => 1n, fail);
    const t = await taskOf(cake, OPEN + 100n * M, client);
    await at(t, OPEN + 100n * M);
    await at(t, OPEN + 100n * M + 300n);
    mode = "late"; // the service answers again for a while: the first outage is over, minutes 0 to 49 are read
    await at(t, OPEN + 100n * M + 400n);
    expect(scanOf(t.memory.race, t.cakeAt).frontier).toBe(OPEN + 49n * M);
    await at(t, OPEN + 100n * M + 700n); // and fails again at minute 50: a second episode, a second alert
    expect(alertsOf(t).filter((a) => a.includes(":stuck:"))).toEqual([
      `race_scan_behind:${t.cakeAt}:stuck:${OPEN + 100n * M}:${BOOK}:0`,
      `race_scan_behind:${t.cakeAt}:stuck:${OPEN + 100n * M + 400n}:${BOOK}:0`,
    ]);
  });

  test("a race subject on a feed the build does not record raises an alert at once", async () => {
    const { client } = hermesOf(() => 1n);
    const t = await taskOf(race(), OPEN + 20n * M, client, { recordable: new Set([hex(1)]) });
    await touchTasks(t.task);
    expect(alertsOf(t)).toContain(`race_scan_behind:${t.cakeAt}:unscannable:1`);
  });
});

describe("the frontier and the holes survive a restart", () => {
  test("saved after a run that moved them, loaded into the next process, which goes on from them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qs51-race-"));
    const path = join(dir, "race.json");
    try {
      const { client, asked } = hermesOf(
        () => 1n,
        (m) => (m < OPEN + 5n * M ? new HermesRefused(404, false) : null),
      );
      const t = await taskOf(race(), OPEN + 40n * M, client);
      let saves = 0;
      t.memory.persistRace = () => (saveRaceState(path, t.memory.race, () => {}, META), void saves++);
      await touchTasks(t.task);
      expect(saves).toBe(1);
      const loaded = loadRaceState(path, () => {}, META);
      expect(loaded.get(t.cakeAt)?.frontier).toBe(OPEN + 39n * M);
      expect(loaded.get(t.cakeAt)?.holes).toEqual([{ from: OPEN, to: OPEN + 4n * M }]);
      const again = await taskOf(race(), OPEN + 41n * M, client);
      again.memory.race.set(again.cakeAt, loaded.get(t.cakeAt)!);
      asked.length = 0;
      await touchTasks(again.task);
      // The hole's first minute is probed (the service may hold it now); the minutes 5 to 39 are not read again.
      expect(asked.filter((m) => m > OPEN + 4n * M && m < OPEN + 40n * M)).toEqual([]);
      expect(asked).toContain(OPEN + 40n * M);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
