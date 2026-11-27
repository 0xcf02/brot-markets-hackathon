/**
 * Purpose: Sprint 51's two low findings of the delta round, closed in Sprint 52 (lane qs). D11: a touch the chain showed and then
 *          no longer shows (a devnet rollback) sets the scan's frontier back to the minute before it, says `touch_vanished` once, and
 *          the scan finds and records the touch again; an earlier touch than the one seen is the book's normal course and alerts
 *          nothing. D8: another wallet's stamp that moves the book's first time reads a race's curves at once, not at the next
 *          ten-minute poll (a review window under ten minutes would otherwise close the book first); a book that did not change
 *          still waits for the poll.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { DBC_PROGRAM_ID } from "@brot/sdk/read";

import { fixtureBytes } from "../../../tests/brot/readers";
import { cakeStampIx } from "../src/cake-ix";
import { touchTasks } from "../src/race-duty";
import { scanOf } from "../src/race-state";
import { raceStamps, STAMP_POLL_SECS } from "../src/race-stamps";
import { KEY } from "./kit/accounts";
import { hermesOf, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
/** Feed 1 climbs 100 a minute from 7,000 (target 8,000: the 10th minute), feed 2 never nears 70,000. */
const climb = (feed: number, minute: bigint) => (feed === 1 ? 7_000n + ((minute - OPEN) / M) * 100n : 1_000n);
type T = Awaited<ReturnType<typeof taskOf>>;
const vanished = (t: T) => t.alerts.filter((a) => a.includes(":vanished:"));
const move = (t: T, now: bigint) => void ((t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = now);

describe("a confirmed touch that later leaves the chain (D11)", () => {
  test("the frontier goes back to the minute before it, it is said once, and the touch is found and recorded again", async () => {
    const { client, asked } = hermesOf(climb);
    const t = await taskOf(race({ touches: { 0: OPEN + 10n * M } }), OPEN + 25n * M, client);
    await touchTasks(t.task);
    const scan = scanOf(t.memory.race, t.cakeAt);
    expect([scan.frontier, scan.seen.get(0)]).toEqual([OPEN + 10n * M, OPEN + 10n * M]);
    expect(vanished(t)).toEqual([]);
    // The cluster rolls back: the Cake the next cycle reads holds no touch.
    t.task.cake = race();
    asked.length = 0;
    // ONE read that does not show it is a node behind (red team L3): the touch is still remembered, nothing is said.
    await touchTasks(t.task);
    expect([scan.seen.get(0), vanished(t)]).toEqual([OPEN + 10n * M, []]);
    t.posted.length = 0;
    t.task.cake = race({ touches: { 0: OPEN + 10n * M } }); // it shows again: the miss is forgotten
    await touchTasks(t.task);
    t.task.cake = race();
    await touchTasks(t.task);
    expect(vanished(t)).toEqual([]); // a single miss again
    // The second miss in a row is a rollback.
    asked.length = 0;
    expect(await touchTasks(t.task)).toBe(1);
    expect(vanished(t)).toEqual([`race_scan_behind:${t.cakeAt}:vanished:0:${OPEN + 10n * M}`]);
    expect(t.details.find((d) => d.stage === "touch_vanished")).toMatchObject({ subject: 0, minute: Number(OPEN + 10n * M) });
    expect(asked[0]).toBe(OPEN + 10n * M); // the scan went on from the minute of the lost touch, not past it
    expect(t.posted).toContainEqual(expect.objectContaining({ at: OPEN + 10n * M }));
    expect(scan.seen.has(0)).toBe(false);
    expect(scan.pending?.minute).toBe(OPEN + 10n * M);
  });

  test("an earlier touch than the one seen, and the same touch every cycle, alert nothing", async () => {
    const { client } = hermesOf(climb);
    const t = await taskOf(race({ touches: { 0: OPEN + 10n * M } }), OPEN + 25n * M, client);
    await touchTasks(t.task);
    await touchTasks(t.task);
    t.task.cake = race({ touches: { 0: OPEN + 6n * M } }); // a faster wallet's proof replaced it
    await touchTasks(t.task);
    expect(scanOf(t.memory.race, t.cakeAt).seen.get(0)).toBe(OPEN + 6n * M);
    expect(vanished(t)).toEqual([]);
    t.task.cake = race({ touches: { 0: OPEN + 6n * M } });
    await touchTasks(t.task);
    expect(vanished(t)).toEqual([]);
  });

  test("another wallet's touch that vanishes is the same: the frontier sets back whoever recorded it", async () => {
    const { client } = hermesOf(climb);
    const t = await taskOf(race({ touches: { 1: OPEN + 8n * M } }), OPEN + 25n * M, client);
    await touchTasks(t.task);
    expect(scanOf(t.memory.race, t.cakeAt).frontier).toBe(OPEN + 8n * M);
    t.task.cake = race({ touches: { 1: OPEN + 12n * M } }); // a later one: only a rollback can show that
    await touchTasks(t.task);
    expect(vanished(t)).toEqual([]); // once is a node behind
    await touchTasks(t.task);
    expect(vanished(t)).toEqual([`race_scan_behind:${t.cakeAt}:vanished:1:${OPEN + 8n * M}`]);
  });
});

function pool(stamp?: bigint) {
  const data = fixtureBytes("dbc-pool-stage0");
  if (stamp !== undefined) {
    const view = new DataView(data.buffer);
    view.setUint8(308, 1);
    view.setBigUint64(344, stamp, true);
  }
  return { owner: DBC_PROGRAM_ID as string, data };
}

describe("the curves are read at once when the book's first time changed (D8)", () => {
  test("another wallet's stamp reads the curves before the next poll; a book that did not change still waits for the poll", async () => {
    const t = await taskOf(race({ curves: true, targets: [0n, 0n] }), OPEN + 30n * M, null);
    const put = (i: number, stamp?: bigint) => t.fake.held.set(String(KEY(24 + i)), pool(stamp));
    put(0);
    put(1);
    const now = OPEN + 30n * M;
    const go = (at: bigint) => {
      move(t, at);
      return raceStamps(t.task);
    };
    await go(now);
    expect(t.fake.reads()).toBe(1);
    await go(now + 30n);
    expect(t.fake.reads()).toBe(1); // nothing changed: the ten-minute poll
    const [a, b] = [OPEN + 20n * M, OPEN + 25n * M];
    put(0, a); // curve 0 graduated (earlier), and another wallet stamped curve 1 (later): the book's first time is now b
    put(1, b);
    t.task.cake = race({ curves: true, targets: [0n, 0n], touches: { 1: b }, bookClosesAt: b + 1_800n });
    expect(await go(now + 60n)).toBe(1); // 60 s later, far from the poll (600 s): read at once, and the earlier curve stamped
    expect(t.fake.reads()).toBe(2);
    const stamp0 = new Uint8Array((await cakeStampIx(t.cakeAt, t.owner, 1, [KEY(24)])).data!);
    expect(t.fake.count(t.fake.sent, stamp0)).toBe(1);
    await go(now + 90n);
    expect(t.fake.reads()).toBe(2); // the same book: no new read until the poll
    expect(STAMP_POLL_SECS).toBe(600n);
  });
});
