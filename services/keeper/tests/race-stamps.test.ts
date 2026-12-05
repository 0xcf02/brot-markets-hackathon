/**
 * Purpose: a race on DBC curves is stamped as each curve graduates (Sprint 51 fix round, lane qs; coordinator H1, diff audit H2):
 *          the curves are read in one batch every ten minutes while one is unstamped (and not at all otherwise), the earliest
 *          eligible curve is stamped while the book is open, a curve later than the book's first stamp is never sent, a third
 *          party's record of a LATER curve cannot make the keeper resolve the wrong winner (the earlier curve is stamped while
 *          the book is still open), a failing stamp is retried to the book's close and alerted before it, and a stamp refused
 *          because the book closed is alerted at once. Fake RPC, the real pool bytes of the captured curves.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { DBC_PROGRAM_ID } from "@brot/sdk/read";

import { fixtureBytes } from "../../../tests/brot/readers";
import { cakeStampIx } from "../src/cake-ix";
import { raceStamps, STAMP_POLL_SECS } from "../src/race-stamps";
import { KEY } from "./kit/accounts";
import { OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
const HOUR = 3_600n;

/** The captured curve at stage 0, or graduated with `stamp` as its `finish_curve_timestamp`. */
function pool(stamp?: bigint) {
  const data = fixtureBytes("dbc-pool-stage0");
  if (stamp !== undefined) {
    const view = new DataView(data.buffer);
    view.setUint8(308, 1);
    view.setBigUint64(344, stamp, true);
  }
  return { owner: DBC_PROGRAM_ID as string, data };
}
type T = Awaited<ReturnType<typeof taskOf>>;
const put = (t: T, i: number, stamp?: bigint) => t.fake.held.set(String(KEY(24 + i)), pool(stamp));
const at = (t: T, now: bigint, ms = Date.now()) => {
  (t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = now;
  t.task.nowMs = ms;
  return raceStamps(t.task);
};
const stampOf = async (t: T, i: number) =>
  new Uint8Array((await cakeStampIx(t.cakeAt, t.owner, 2 ** i, [KEY(24 + i)])).data!);
const alerts = (t: T) => t.alerts.filter((a) => a.startsWith("race_scan_behind"));

describe("a race on curves is stamped as each curve graduates", () => {
  test("the curves are read once every ten minutes, not every cycle, and a graduated one is stamped at the next read", async () => {
    const t = await taskOf(race({ curves: true, targets: [0n, 0n] }), OPEN + 30n * M, null);
    for (const i of [0, 1]) put(t, i);
    await at(t, OPEN + 30n * M);
    await at(t, OPEN + 31n * M);
    expect([t.fake.reads(), t.fake.sent.length]).toEqual([1, 0]);
    put(t, 0, OPEN + 35n * M); // curve 0 graduates five minutes after the first read
    await at(t, OPEN + 30n * M + STAMP_POLL_SECS - 1n);
    expect(t.fake.reads()).toBe(1);
    expect(await at(t, OPEN + 30n * M + STAMP_POLL_SECS)).toBe(1);
    expect([t.fake.reads(), t.fake.count(t.fake.sent, await stampOf(t, 0))]).toEqual([2, 1]);
  });

  test("another wallet's stamp of a LATER curve closes the book early: the earlier curve is still stamped, the later one never sent", async () => {
    const [a, b, c] = [OPEN + 40n * M, OPEN + 50n * M, OPEN + 60n * M];
    // Curve 1 was stamped by a third party at its own time; the book closes twelve hours after it.
    const cake = race({ curves: true, targets: [0n, 0n, 0n], touches: { 1: b }, bookClosesAt: b + 12n * HOUR });
    const t = await taskOf(cake, OPEN + 70n * M, null);
    put(t, 0, a);
    put(t, 1, b);
    put(t, 2, c);
    expect(await at(t, OPEN + 70n * M)).toBe(1);
    expect([t.fake.count(t.fake.sent, await stampOf(t, 0)), t.fake.count(t.fake.sent, await stampOf(t, 2))]).toEqual([
      1, 0,
    ]);
    expect(t.fake.sent.length).toBe(1);
  });

  test("a stamp that keeps failing is retried on a minute's scale and alerted before the book closes", async () => {
    const t0 = await taskOf(race({ curves: true, targets: [0n] }), OPEN, null);
    const refuse = [await stampOf(t0, 0)];
    const close = OPEN + 600n * M; // ten hours after the opening
    const t = await taskOf(race({ curves: true, targets: [0n], bookClosesAt: close }), OPEN + 70n * M, null, {
      refuse,
    });
    put(t, 0, OPEN + 50n * M);
    const start = Date.now();
    await at(t, close - 30_000n, start); // more than six hours before the close: a first failed try, nothing alerted yet
    expect(t.report.failed).toBe(1);
    expect(alerts(t)).toEqual([]);
    await at(t, close - 500n, start + 61_000); // ten minutes left: alerted at once, and at the 10-minute mark
    expect(alerts(t)).toEqual(
      expect.arrayContaining([
        `race_scan_behind:${t.cakeAt}:touch:${OPEN + 50n * M}:${close}`,
        `race_scan_behind:${t.cakeAt}:closing:${close}:600`,
      ]),
    );
    expect(t.details.find((d) => d.stage === "touch_unrecorded")?.what).toBe("stamp");
    await at(t, close - 100n, start + 62_000); // within ten minutes the stamp is tried at every run
    expect(t.report.failed).toBe(3);
  });

  test("a stamp refused because the book closed is alerted at once, naming the subject and the review's end", async () => {
    const t0 = await taskOf(race({ curves: true, targets: [0n] }), OPEN, null);
    const refuse = [await stampOf(t0, 0)];
    const t = await taskOf(race({ curves: true, targets: [0n] }), OPEN + 70n * M, null, { refuse, code: 6346n });
    put(t, 0, OPEN + 50n * M);
    await at(t, OPEN + 70n * M);
    expect(alerts(t)).toContain(`race_scan_behind:${t.cakeAt}:late:${OPEN + 50n * M}`);
    const said = t.details.find((d) => d.stage === "touch_refused_late")!;
    expect([said.subject, said.what, said.runbook]).toEqual([0, "stamp", "race-scan-behind"]);
  });

  test("a race with every curve stamped, or a closed book, reads nothing", async () => {
    const t = await taskOf(race({ curves: true, targets: [0n], touches: { 0: OPEN + 40n * M } }), OPEN + 70n * M, null);
    expect([await at(t, OPEN + 70n * M), t.fake.reads()]).toEqual([0, 0]);
    const closed = await taskOf(
      race({ curves: true, targets: [0n], bookClosesAt: OPEN + 60n * M }),
      OPEN + 70n * M,
      null,
    );
    expect([await at(closed, OPEN + 70n * M), closed.fake.reads()]).toEqual([0, 0]);
  });
});
