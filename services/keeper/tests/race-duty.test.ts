/**
 * Purpose: the keeper proves a race's earliest touch in its minute and replaces a later one with an earlier proof (Sprint 51,
 *          lane qs; QUESTION-FORMATS-SPEC 1.0.5 section 6.8), on a fake Pyth service and a fake landing: the minutes are asked for
 *          in order, once each, 30 a run at most; the first minute whose first update is at or past a target is posted and
 *          recorded in its own transaction (every subject that touches in that minute, ties), and the scan ends there; with a
 *          touch already on the chain the scan never asks for a minute past it and finds an earlier one for the same or another
 *          subject; a failed request keeps its minute, a young 404 waits, an old one is skipped; no key, a feed the devnet build
 *          does not record, a percent target with no baseline and a closed book ask for nothing; the alerts say a lagging scan, a
 *          closing book and a touch that will not record (race-holes.test.ts has the alerts); and a minute with no touch reads nothing from the chain. The bytes
 *          are the Codama client's `cake_record` of `what` 3 with `at` the minute.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Direction, PROGRAM_ID } from "@brot/sdk/read";

import { getCakeRecordInstruction } from "../../../packages/sdk/src/idl/generated/instructions";
import { cakeTouchIx } from "../src/cake-ix";
import { HermesRefused } from "../src/pyth-hermes";
import { CATCH_UP_MINUTES_PER_RUN, CATCH_UP_PARALLEL, SCAN_MINUTES_PER_RUN, touchTasks } from "../src/race-duty";
import { scanOf } from "../src/race-state";
import { DEADLINE, hermesOf, hex, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
/** Feed 1 climbs 100 a minute from 7,000 (target 8,000: the 10th minute), feed 2 never nears 70,000. */
const climb = (feed: number, minute: bigint) => (feed === 1 ? 7_000n + ((minute - OPEN) / M) * 100n : 1_000n);

describe("a race's touches", () => {
  test("the minutes are asked for in order, once each; the first touch is posted and recorded in its own minute", async () => {
    const { client, asked } = hermesOf(climb);
    const t = await taskOf(race(), OPEN + 25n * M + 10n, client);
    expect(await touchTasks(t.task)).toBe(1);
    expect(asked).toEqual(Array.from({ length: 11 }, (_, i) => OPEN + BigInt(i) * M));
    expect(t.posted).toEqual([{ at: OPEN + 10n * M, feeds: [hex(1)] }]);
    const expected = getCakeRecordInstruction(
      { cake: t.cakeAt, owner: t.owner, what: 3, subjects: 1, at: OPEN + 10n * M },
      { programAddress: PROGRAM_ID },
    );
    expect(t.fake.count(t.fake.sent, new Uint8Array(expected.data ?? []))).toBe(1);
    expect(t.fake.sent.length).toBe(1);
    // The frontier does not pass the touch's minute on the keeper's own word (red team M1): the next run, whose Cake does
    // not show the touch yet, reads that one minute again; once the Cake shows it, the minute is read for the others only.
    asked.length = 0;
    await touchTasks(t.task);
    expect(asked).toEqual([OPEN + 10n * M]);
    const shown = await taskOf(race({ touches: { 0: OPEN + 10n * M } }), OPEN + 25n * M + 10n, client);
    shown.memory.race.set(shown.cakeAt, scanOf(t.memory.race, t.cakeAt));
    asked.length = 0;
    expect(await touchTasks(shown.task)).toBe(0);
    expect(asked).toEqual([OPEN + 10n * M]); // the other subject's reading of the minute; then nothing past it
    expect(scanOf(shown.memory.race, shown.cakeAt).frontier).toBe(OPEN + 10n * M);
    expect(scanOf(shown.memory.race, shown.cakeAt).pending).toBeNull();
  });

  test("a touch is the instruction of the Codama client: what 3, the minute as `at`, the proof after the four slots", async () => {
    const t = await taskOf(race(), OPEN, null);
    const proof = t.owner;
    const mine = await cakeTouchIx(t.cakeAt, t.owner, 1, OPEN + 7n * M, proof);
    const codama = getCakeRecordInstruction(
      { cake: t.cakeAt, owner: t.owner, what: 3, subjects: 2, at: OPEN + 7n * M },
      { programAddress: PROGRAM_ID },
    );
    expect(Array.from(mine.data ?? [])).toEqual(Array.from(codama.data ?? []));
    expect(mine.accounts?.map((a) => a.address)).toEqual([...(codama.accounts ?? []).map((a) => a.address), proof]);
  });

  test("subjects that touch in the same minute all record: a tie", async () => {
    const { client } = hermesOf((feed, minute) => (minute >= OPEN + 5n * M ? 100_000n : 0n) + BigInt(feed));
    const t = await taskOf(race(), OPEN + 20n * M, client);
    expect(await touchTasks(t.task)).toBe(2);
    expect(t.posted).toEqual([{ at: OPEN + 5n * M, feeds: [hex(1), hex(2)] }]);
    expect(t.fake.sent.length).toBe(2);
  });

  test("at most 30 minutes a run, from where the last run stopped", async () => {
    const { client, asked } = hermesOf(() => 1n);
    const inner = client.updateAt;
    let [live, peak] = [0, 0];
    client.updateAt = async (f, a) => {
      peak = Math.max(peak, ++live);
      await new Promise((r) => setTimeout(r, 1));
      live--;
      return inner(f, a);
    };
    const long = race();
    [long.content.deadlineAt, long.bookClosesAt] = [OPEN + 600n * M, OPEN + 600n * M + 3_600n];
    // Level (fewer than 30 behind): one run reads what is there. Far behind: 120 a run, four requests at a time, in order.
    const t = await taskOf(long, OPEN + 400n * M + 10n, client);
    await touchTasks(t.task);
    expect([asked.length, peak]).toEqual([CATCH_UP_MINUTES_PER_RUN, CATCH_UP_PARALLEL]);
    expect(asked[asked.length - 1]).toBe(OPEN + 119n * M);
    await touchTasks(t.task);
    expect([asked.length, asked[CATCH_UP_MINUTES_PER_RUN]]).toEqual([240, OPEN + 120n * M]);
    const level = await taskOf(long, OPEN + 20n * M + 10n, client);
    asked.length = 0;
    await touchTasks(level.task);
    expect(asked.length).toBeLessThanOrEqual(SCAN_MINUTES_PER_RUN);
    expect(t.fake.sent.length).toBe(0);
  });

  test("with a touch on the chain it asks for no minute past it, and records an earlier one of another subject", async () => {
    // Subject 0 touched at +10 minutes; subject 1 reaches its target at +4 minutes (earlier): it replaces nothing, it is first.
    const cake = race({ touches: { 0: OPEN + 10n * M }, touchPrice: 8_100n });
    const { client, asked } = hermesOf((feed, minute) => (feed === 2 && minute >= OPEN + 4n * M ? 70_100n : 0n));
    const t = await taskOf(cake, OPEN + 50n * M, client);
    expect(await touchTasks(t.task)).toBe(1);
    expect(Math.max(...asked.map(Number))).toBeLessThanOrEqual(Number(OPEN + 10n * M));
    expect(t.posted).toEqual([{ at: OPEN + 4n * M, feeds: [hex(2)] }]);
  });

  test("a keeper that missed the first touch replaces the later one it finds: the chain holds minute 10, the proof is minute 6", async () => {
    const cake = race({ touches: { 0: OPEN + 10n * M }, touchPrice: 8_100n });
    const { client, asked } = hermesOf((feed, minute) => (feed === 1 && minute >= OPEN + 6n * M ? 8_050n : 0n));
    const t = await taskOf(cake, OPEN + 50n * M, client);
    expect(await touchTasks(t.task)).toBe(1);
    expect(t.posted).toEqual([{ at: OPEN + 6n * M, feeds: [hex(1)] }]);
    expect(asked.every((m) => m <= OPEN + 6n * M)).toBe(true); // the scan ended at the touch
    // Already holding its earliest, a subject is not asked about the same or a later minute.
    const mine = race({ touches: { 0: OPEN + 3n * M }, directions: [Direction.Above] });
    const again = hermesOf(() => 9_999n);
    const u = await taskOf(mine, OPEN + 50n * M, again.client);
    expect(await touchTasks(u.task)).toBe(1); // subject 1 (70,000) is not reached: only minutes <= 3 asked, subject 0 wants < 3
    expect(again.asked.every((m) => m <= OPEN + 3n * M)).toBe(true);
  });

  test("a failed request keeps its minute; a young 404 waits; an old one is skipped; a 403 is alerted", async () => {
    const down = hermesOf(climb, () => new HermesRefused(503, false));
    const a = await taskOf(race(), OPEN + 5n * M + 10n, down.client);
    expect(await touchTasks(a.task)).toBe(0);
    expect([down.asked.length, scanOf(a.memory.race, a.cakeAt).frontier, a.fake.sent.length]).toEqual([1, null, 0]);
    const young = hermesOf(climb, () => new HermesRefused(404, false));
    const b = await taskOf(race(), OPEN + 2n * M + 10n, young.client);
    await touchTasks(b.task);
    // Not ten minutes old: not yet. The joint request and each of the two feeds alone were each answered 404 (a verdict per feed).
    expect([young.asked.length, scanOf(b.memory.race, b.cakeAt).frontier]).toEqual([3, null]);
    const old = hermesOf(climb, (m) => (m === OPEN ? new HermesRefused(404, false) : null));
    const c = await taskOf(race(), OPEN + 20n * M, old.client);
    await touchTasks(c.task);
    expect(old.asked[0]).toBe(OPEN); // asked, kept as a HOLE (unread, alerted: race-holes.test.ts), and the scan goes on
    expect(old.asked.length).toBeGreaterThan(1);
    expect(scanOf(c.memory.race, c.cakeAt).holes).toEqual([{ from: OPEN, to: OPEN }]);
    const refused = hermesOf(climb, () => new HermesRefused(403, true));
    const d = await taskOf(race(), OPEN + 20n * M, refused.client);
    await touchTasks(d.task);
    expect(d.alerts).toContain(`cake_feed_unfetchable:${d.cakeAt}:race`);
  });

  test("a proof published more than a minute after its minute is no touch", async () => {
    const { client } = hermesOf(
      () => 100_000n,
      () => null,
      61n,
    );
    const t = await taskOf(race(), OPEN + 5n * M + 10n, client);
    expect(await touchTasks(t.task)).toBe(0);
    expect(t.posted).toEqual([]);
  });

  test("no key, a feed the build does not record, a percent target with no baseline and a closed book ask for nothing", async () => {
    const noKey = await taskOf(race(), OPEN + 20n * M, null);
    expect(await touchTasks(noKey.task)).toBe(0);
    expect(noKey.alerts).toContain(`cake_feed_unfetchable:${noKey.cakeAt}:race`);
    const only = hermesOf(() => 100_000n);
    const recordable = await taskOf(race(), OPEN + 20n * M, only.client, { recordable: new Set([hex(1)]) });
    await touchTasks(recordable.task);
    expect(recordable.posted).toEqual([{ at: OPEN, feeds: [hex(1)] }]); // feed 2 is never asked for nor posted
    for (const cake of [race({ fields: [1, 1], targets: [100n, 100n] }), race({ bookClosesAt: OPEN + 10n * M })]) {
      const quiet = hermesOf(() => 100_000n);
      const t = await taskOf(cake, OPEN + 20n * M, quiet.client);
      expect([await touchTasks(t.task), quiet.asked]).toEqual([0, []]);
    }
  });

  test("a minute with no touch reads nothing from the chain: no simulation, no send", async () => {
    const { client } = hermesOf(() => 1n);
    const t = await taskOf(race(), OPEN + 20n * M, client);
    await touchTasks(t.task);
    expect([t.fake.simulated.length, t.fake.sent.length]).toEqual([0, 0]);
  });
});
