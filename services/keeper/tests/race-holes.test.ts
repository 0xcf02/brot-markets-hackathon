/**
 * Purpose: a race's scan never passes a minute it did not read, and says so before the book closes (Sprint 51 fix round, lane qs;
 *          red team H1 to H4, M1, M2, L3; diff audit M2, M3, L4, L6): a feed absent from the answer keeps the minute (and the
 *          answer's other blobs are read); a minute the service no longer holds is a hole, alerted at once and probed again;
 *          a failing service with a later touch already in the book, under 30 minutes unread, alerts when it has been stuck five
 *          minutes and again at 6 h, 1 h, 10 min and 1 min before the close; a record refused because the book closed alerts at
 *          once with the review's end; a throw under the posting is a failed try of the touch on a minute's scale; a dry run is
 *          no failed try; the frontier and holes survive a restart through the state file.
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
const at = (t: Awaited<ReturnType<typeof taskOf>>, now: bigint, ms = Date.now()) => {
  (t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = now;
  t.task.nowMs = ms;
  return touchTasks(t.task);
};
const alertsOf = (t: Awaited<ReturnType<typeof taskOf>>) => t.alerts.filter((a) => a.startsWith("race_scan_behind"));

describe("a minute is read or it is not passed", () => {
  test("a feed absent from the joint answer is asked for alone, and the frontier stays at the minute until it is read", async () => {
    let omit = true;
    const { client, asked } = hermesBlobs(
      () => 1n,
      (feed, minute) => omit && feed === 2 && minute === OPEN + 3n * M,
    );
    const t = await taskOf(race(), OPEN + 20n * M, client);
    await touchTasks(t.task);
    const scan = scanOf(t.memory.race, t.cakeAt);
    expect([scan.frontier, scan.stuck?.minute]).toEqual([OPEN + 2n * M, OPEN + 3n * M]);
    expect(asked.filter((a) => a.minute === OPEN + 3n * M).map((a) => a.feeds)).toEqual([[1, 2], [2]]);
    omit = false;
    await touchTasks(t.task);
    expect([scan.frontier, scan.stuck]).toEqual([OPEN + 19n * M, null]);
  });

  test("feeds in different blobs are each read and each proved from its own blob", async () => {
    const { client } = hermesBlobs((feed, minute) => (minute >= OPEN + 5n * M ? 100_000n : 0n) + BigInt(feed));
    const t = await taskOf(race(), OPEN + 20n * M, client);
    expect(await touchTasks(t.task)).toBe(2);
    expect(t.posted).toEqual([
      { at: OPEN + 5n * M, feeds: [hex(1)] },
      { at: OPEN + 5n * M, feeds: [hex(2)] },
    ]);
  });

  test("minutes the service no longer holds are holes: alerted at once, kept, and probed again when the service answers", async () => {
    let down = true;
    const climb = (feed: number, minute: bigint) => (feed === 1 && minute >= OPEN + 10n * M ? 8_050n : 1n);
    const { client } = hermesOf(climb, () => (down ? new HermesRefused(404, false) : null));
    const t = await taskOf(race(), OPEN + 40n * M, client);
    await touchTasks(t.task);
    const scan = scanOf(t.memory.race, t.cakeAt);
    // More than 30 behind: the run reads up to 120 minutes (four at a time), so it reaches minute 30, the last one old enough.
    expect([scan.frontier, scan.holes]).toEqual([OPEN + 30n * M, [{ from: OPEN, to: OPEN + 30n * M }]]);
    expect(alertsOf(t)).toContain(`race_scan_behind:${t.cakeAt}:hole:${OPEN}`);
    const said = t.details.find((d) => d.stage === "unreadable")!;
    // 31 minutes in the hole and 9 young ones not readable yet.
    expect([said.unreadMinutes, said.firstHole, said.lastHole, said.runbook]).toEqual([40, Number(OPEN), Number(OPEN + 30n * M), "race-scan-behind"]);
    expect(t.logs.some((l) => l.minutes === 31)).toBe(true);
    down = false;
    expect(await at(t, OPEN + 40n * M)).toBe(1); // the probe reaches minute 10 and records the touch the hole hid
    expect(t.posted).toEqual([{ at: OPEN + 10n * M, feeds: [hex(1)] }]);
  });

  test("a hole is not a scanned minute: it counts in the alert until the service answers for it", async () => {
    let down = true;
    const { client } = hermesOf(() => 1n, (m) => (down && m < OPEN + 20n * M ? new HermesRefused(404, false) : null));
    const t = await taskOf(race(), OPEN + 25n * M, client);
    await touchTasks(t.task);
    const scan = scanOf(t.memory.race, t.cakeAt);
    expect(scan.holes.length).toBe(1);
    down = false;
    await at(t, OPEN + 25n * M);
    expect(scan.holes).toEqual([]);
  });
});

describe("an alert before the book closes", () => {
  const BOOK = OPEN + 20n * M + 43_200n;
  const later = () => race({ touches: { 0: OPEN + 20n * M }, bookClosesAt: BOOK, touchPrice: 9_000n });

  test("a later touch in the book, the service failing, under 30 minutes unread: alerted when stuck and at every mark", async () => {
    const { client } = hermesOf(() => 1n, () => new HermesRefused(503, false));
    const t = await taskOf(later(), OPEN + 25n * M, client);
    await at(t, OPEN + 25n * M);
    expect(alertsOf(t)).toEqual([]); // one failed read is not yet an outage
    await at(t, OPEN + 25n * M + 300n);
    expect(alertsOf(t)).toEqual([`race_scan_behind:${t.cakeAt}:stuck:${OPEN + 25n * M}`]);
    for (const [left, mark] of [[21_000n, 21_600], [3_000n, 3_600], [500n, 600], [30n, 60]] as const) {
      await at(t, BOOK - left);
      expect(alertsOf(t)).toContain(`race_scan_behind:${t.cakeAt}:closing:${mark}`);
    }
    const last = t.details.filter((d) => d.stage === "closing").pop()!;
    expect([last.unreadMinutes, last.bookClosesAt, last.reviewEndsAt, last.runbook]).toEqual([21, Number(BOOK), Number(BOOK + 43_200n), "race-scan-behind"]);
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
      `race_scan_behind:${t.cakeAt}:stuck:${OPEN + 100n * M}`,
      `race_scan_behind:${t.cakeAt}:stuck:${OPEN + 100n * M + 400n}`,
    ]);
  });

  test("a race subject on a feed the build does not record raises an alert at once", async () => {
    const { client } = hermesOf(() => 1n);
    const t = await taskOf(race(), OPEN + 20n * M, client, { recordable: new Set([hex(1)]) });
    await touchTasks(t.task);
    expect(alertsOf(t)).toContain(`race_scan_behind:${t.cakeAt}:unscannable:1`);
  });
});

describe("a touch the keeper cannot get into the book", () => {
  const climb = (feed: number, minute: bigint) => (feed === 1 && minute >= OPEN + 10n * M ? 8_050n : 1n);
  const touchData = (t: Awaited<ReturnType<typeof taskOf>>) =>
    getCakeRecordInstruction(
      { cake: t.cakeAt, owner: t.owner, what: 3, subjects: 1, at: OPEN + 10n * M },
      { programAddress: PROGRAM_ID },
    ).data;

  test("a record refused because the book closed alerts at once, naming the subject, the minute and the review's end", async () => {
    const { client } = hermesOf(climb);
    const probe = await taskOf(race(), OPEN + 30n * M, client);
    const refuse = [new Uint8Array(touchData(probe) ?? [])];
    const t = await taskOf(race(), OPEN + 30n * M, client, { refuse, code: 6346n });
    await touchTasks(t.task);
    expect(alertsOf(t)).toContain(`race_scan_behind:${t.cakeAt}:late:${OPEN + 10n * M}`);
    const said = t.details.find((d) => d.stage === "touch_refused_late")!;
    expect([said.subject, said.minute, said.reviewEndsAt, said.runbook]).toEqual([0, Number(OPEN + 10n * M), Number(OPEN + 6_000n + 3_600n + 43_200n), "race-scan-behind"]);
  });

  test("a throw under the posting (an RPC 429) is a failed try of the touch on a minute's scale, never the Cake's back-off", async () => {
    const { client } = hermesOf(climb);
    const t = await taskOf(race(), OPEN + 30n * M, client);
    (t.task.deps as { postProofs: unknown }).postProofs = async () => {
      throw new Error("429 Too Many Requests");
    };
    const start = Date.now();
    expect(await at(t, OPEN + 30n * M, start)).toBe(0); // no throw out of the duty
    const scan = scanOf(t.memory.race, t.cakeAt);
    expect([t.report.failed, scan.tries.count, scan.tries.nextAt - start]).toEqual([1, 1, 60_000]);
    await at(t, OPEN + 30n * M, start + 30_000); // inside the minute: not tried
    expect(scan.tries.count).toBe(1);
    await at(t, OPEN + 30n * M, start + 61_000);
    await at(t, OPEN + 30n * M, start + 200_000);
    expect(alertsOf(t)).toContain(`race_scan_behind:${t.cakeAt}:touch:${OPEN + 10n * M}`); // three tries
    expect(t.memory.tries(`cake:${t.cakeAt}`)).toBe(0); // the Cake's own back-off is untouched
  });

  test("with the book about to close the touch is retried at every run, and alerted at once", async () => {
    const { client } = hermesOf(climb);
    const t = await taskOf(race({ bookClosesAt: OPEN + 30n * M + 300n }), OPEN + 30n * M, client);
    (t.task.deps as { postProofs: unknown }).postProofs = async () => ({ unproven: [], failed: "the VAA", wouldSend: false });
    const start = Date.now();
    await at(t, OPEN + 30n * M, start);
    expect(scanOf(t.memory.race, t.cakeAt).tries.nextAt).toBe(start);
    expect(alertsOf(t)).toContain(`race_scan_behind:${t.cakeAt}:touch:${OPEN + 10n * M}`);
  });

  test("a dry run is no failed try and pages nothing", async () => {
    const { client } = hermesOf(climb);
    const t = await taskOf(race({ bookClosesAt: OPEN + 30n * M + 300n }), OPEN + 30n * M, client);
    (t.task.landing as { dryRun: boolean }).dryRun = true;
    await touchTasks(t.task);
    expect([t.report.failed, scanOf(t.memory.race, t.cakeAt).pending, t.fake.sent.length]).toEqual([0, null, 0]);
    expect(alertsOf(t)).toEqual([]);
  });

  test("the frontier does not pass a touch the chain never shows: the minute is read and recorded again", async () => {
    const { client, asked } = hermesOf(climb);
    const t = await taskOf(race(), OPEN + 30n * M, client);
    await touchTasks(t.task);
    expect(scanOf(t.memory.race, t.cakeAt).frontier).toBe(OPEN + 9n * M);
    asked.length = 0;
    await touchTasks(t.task); // the Cake of this cycle still shows nothing
    expect(asked).toEqual([OPEN + 10n * M]);
    expect(t.fake.sent.length).toBe(2);
  });
});

describe("the frontier and the holes survive a restart", () => {
  test("saved after a run that moved them, loaded into the next process, which goes on from them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qs51-race-"));
    const path = join(dir, "race.json");
    try {
      const { client, asked } = hermesOf(() => 1n, (m) => (m < OPEN + 5n * M ? new HermesRefused(404, false) : null));
      const t = await taskOf(race(), OPEN + 40n * M, client);
      let saves = 0;
      t.memory.persistRace = () => (saveRaceState(path, t.memory.race, () => {}), void saves++);
      await touchTasks(t.task);
      expect(saves).toBe(1);
      const loaded = loadRaceState(path, () => {});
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
