/**
 * Purpose: the delta round's alerts of a race (Sprint 51, lane qs; red team D1, D2, D5, D10), each turned from the reviewer's
 *          proof (`red-team-delta-work/delta.test.ts`, which asserted the defect): a book that moves says its marks again and
 *          says at once that another hand's touch is in the book with minutes unread (D1); a race the pass never reaches is
 *          alerted every cycle before its book closes, and within ten minutes of the close any unread minute is said (D2); each
 *          new hole alerts once, is probed on its own schedule and a hole being filled does not alert every run (D5); a long
 *          stuck read says its alert again every six hours (D10). The fix's absence fails each test at its named assertion.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the delta round)
 */
import { describe, expect, test } from "bun:test";
import { potCakeAddress, Status } from "@brot/sdk/read";

import { cakeDuties, type CakeDutyDeps } from "../src/cake-duty";
import { createCakeMemory } from "../src/cake-memory";
import { HermesRefused } from "../src/pyth-hermes";
import { touchTasks } from "../src/race-duty";
import { racePass, watchRaces } from "../src/race-pass";
import { scanOf } from "../src/race-state";
import { KEY } from "./kit/accounts";
import { fakeLanding } from "./kit/fake-landing";
import { DEADLINE, HOLD, hermesOf, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
type T = Awaited<ReturnType<typeof taskOf>>;

/** The alert as cake-duty.ts wires it: said once per `kind:key` for the life of the process. */
function deduped(t: T, said: string[] = []) {
  const alert = (kind: string, key: string) =>
    void (t.memory.firstAlert(`${kind}:${key}`) && said.push(`${kind}:${key}`));
  (t.task as { alert: unknown }).alert = alert;
  return { said, alert };
}
const at = (t: T, now: bigint) => {
  (t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = now;
  t.task.nowMs = Date.now() + Number(now - OPEN) * 1_000; // wall time moves with chain time, never behind the real clock
  return touchTasks(t.task);
};
/** A race a day or more long: its opening moved back, so the marks of six hours are inside it. */
const spanning = (cake: ReturnType<typeof race>, secs: bigint) => {
  (cake.content as { opensAt: bigint }).opensAt = OPEN - secs;
  (cake as { createdAt: bigint }).createdAt = OPEN - secs;
  return cake;
};

describe("D1: a book that moves is a new episode", () => {
  test("its marks are said again, and at once that a touch by another hand is in the book with minutes unread", async () => {
    const { client } = hermesOf(
      () => 1n,
      () => new HermesRefused(503, false),
    );
    const firstClose = DEADLINE + 3_600n;
    const t = await taskOf(spanning(race(), 86_400n), firstClose - 22_000n, client);
    const { said } = deduped(t);
    for (const left of [22_000n, 21_000n, 3_000n, 500n, 30n]) await at(t, firstClose - left);
    expect(said.filter((a) => a.includes(":closing:")).length).toBe(4);
    // 20 s before that close another wallet records subject 1's touch at the deadline's minute: the book now closes twelve
    // hours later and pays subject 1; subject 0 may have touched in any of the day of minutes this keeper never read.
    const recordedAt = firstClose - 20n;
    const moved = recordedAt + BigInt(HOLD);
    t.task.cake = spanning(race({ touches: { 1: DEADLINE }, bookClosesAt: moved, touchPrice: 70_000n }), 86_400n);
    const before = said.length;
    for (let now = recordedAt + 60n; now < moved; now += 60n) await at(t, now);
    expect(scanOf(t.memory.race, t.cakeAt).frontier).toBeNull(); // not one minute was ever read
    const after = said.slice(before);
    expect(after).toContain(`race_scan_behind:${t.cakeAt}:foreign:${moved}:${DEADLINE}`);
    for (const mark of [21_600, 3_600, 600, 60])
      expect(after).toContain(`race_scan_behind:${t.cakeAt}:closing:${moved}:${mark}`);
    const stuck = after.filter((a) => a.includes(":stuck:"));
    expect(stuck.length).toBeGreaterThan(0); // the stuck episode of the first book is said again for the second
    expect(stuck.every((a) => a.includes(`:${moved}:`))).toBe(true);
  });
});

describe("D2: every open race is alerted every cycle, apart from the scan pass", () => {
  test("two races with the same book close after a restart: the one the pass never reaches is alerted before its book closes", async () => {
    let nowMs = 1_000_000;
    const { client } = hermesOf(() => 1n);
    const slow = {
      async updateAt(feeds: readonly string[], minute: bigint) {
        nowMs += 130; // four requests at a time, about half a second a batch
        return client.updateAt(feeds, minute);
      },
    };
    const old = () => spanning(race(), 30n * 86_400n);
    const close = DEADLINE + 3_600n;
    const a = await taskOf(old(), close - 21_600n, slow as never);
    const b = await taskOf(old(), close - 21_600n, slow as never);
    (b.task as { cakeAt: unknown }).cakeAt = await potCakeAddress(KEY(22));
    (b.task as { deps: unknown }).deps = a.task.deps; // one keeper: one memory, one clock
    (a.task.deps as { nowMs: () => number }).nowMs = () => nowMs;
    const { said, alert } = deduped(a);
    const cakes = [a, b].map((x) => ({
      ...{ campaign: x.task.campaign, cakeAt: x.task.cakeAt, cake: x.task.cake },
      pot: true,
    }));
    const report = { cakes: 0, recorded: 0, resolved: 0, poolsUpdated: 0, failed: 0 };
    for (let now = close - 21_600n; now < close; now += 60n) {
      for (const t of [a, b]) (t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = now;
      watchRaces(a.task.deps, cakes, now, alert); // the cycle's watch, before its duties
      await racePass(a.task.deps, [a.task, b.task], null, report);
      nowMs += 45_000;
    }
    expect(scanOf(a.memory.race, b.task.cakeAt).frontier).toBeNull(); // B: not one minute read in the last six hours
    expect(said).toContain(`race_scan_behind:${b.task.cakeAt}:closing:${close}:21600`); // and yet it was told
    expect(said).toContain(`race_scan_behind:${a.task.cakeAt}:closing:${close}:21600`);
  });

  test("within ten minutes of the close any unread minute is said, though the backlog is under a run's scan", async () => {
    const t = await taskOf(race(), DEADLINE - 3_000n, null);
    const { said, alert } = deduped(t);
    const close = t.task.cake.bookClosesAt;
    scanOf(t.memory.race, t.cakeAt).frontier = DEADLINE - 20n * M; // twenty minutes behind
    const cakes = [{ campaign: t.task.campaign, cakeAt: t.cakeAt, cake: t.task.cake, pot: true }];
    for (const left of [3_000n, 1_000n]) watchRaces(t.task.deps, cakes, close - left, alert);
    expect(said).toEqual([]); // 20 minutes behind at an hour to the close is a run's work
    watchRaces(t.task.deps, cakes, close - 500n, alert);
    expect(said).toEqual([`race_scan_behind:${t.cakeAt}:closing:${close}:600`]);
  });
});

describe("D2, through the cycle's duties", () => {
  test("a run whose time budget is spent before any race is reached still alerts the race before its book closes", async () => {
    const owner = KEY(21);
    const cakeAt = await potCakeAddress(owner);
    const cake = spanning(race(), 86_400n);
    const close = cake.bookClosesAt;
    const said: string[] = [];
    const alerter = { alert: (kind: string, key: string) => (said.push(`${kind}:${key}`), true) };
    const deps = { memory: createCakeMemory(), alerter, price: null, log: () => {}, budgetMs: 0 } as unknown as CakeDutyDeps;
    const landing = await fakeLanding().landing();
    const view = {
      chain: { unixTimestamp: close - 500n, slot: 10n, epoch: 0n },
      ...{ campaigns: [], metrics: new Map() },
      pots: [{ address: owner, pot: { status: Status.Open, reviewWindowSecs: 43_200 }, cakeAt, cake }],
    };
    await cakeDuties(deps, landing, view as never);
    expect(scanOf(deps.memory.race, cakeAt).frontier).toBeNull(); // not a minute read: the duties never started
    expect(said).toContain(`race_scan_behind:${cakeAt}:closing:${close}:600`);
  });
});

describe("D5 and D10: holes after the first, and a long episode", () => {
  test("a second hole alerts on its own and is probed on its own schedule; a hole being filled does not alert every run", async () => {
    let episode = true; // minutes 0 to 4 are gone for good; minutes 50 to 65 are 404 for a while, then served again
    const gone = (m: bigint) =>
      m < OPEN + 5n * M || (episode && m >= OPEN + 50n * M && m <= OPEN + 65n * M)
        ? new HermesRefused(404, false)
        : null;
    const { client, asked } = hermesOf(() => 1n, gone);
    const close = OPEN + 95n * M + BigInt(HOLD);
    const t = await taskOf(
      race({ touches: { 1: OPEN + 90n * M }, bookClosesAt: close, touchPrice: 70_000n }),
      OPEN + 40n * M,
      client,
    );
    const { said } = deduped(t);
    for (let now = OPEN + 40n * M; now <= OPEN + 80n * M; now += M) await at(t, now);
    const holes = () => said.filter((a) => a.includes(":hole:"));
    expect(scanOf(t.memory.race, t.cakeAt).holes.length).toBe(2);
    expect(holes().map((a) => a.split(":")[3 + 1])).toEqual(["1", "2"]); // one alert for each of the two episodes
    episode = false; // the service holds minutes 50 to 65 again
    asked.length = 0;
    for (let now = OPEN + 81n * M; now <= OPEN + 99n * M + 10n * 3_600n; now += 600n) await at(t, now); // ten hours
    expect(asked.some((m) => m >= OPEN + 50n * M && m <= OPEN + 65n * M)).toBe(true); // asked for again, whatever hole 1 did
    expect(scanOf(t.memory.race, t.cakeAt).holes.map((h) => h.from)).toEqual([OPEN]); // only the first stays
    // Healing says nothing new: the hole that stays (the first, gone for good) repeats its alert once per six-hour window, not
    // once per run, and no third episode appears.
    const windows = holes().map((a) => a.split(":")[5]);
    expect(new Set(windows).size).toBe(windows.length - 1); // one alert per window, but the first window's two episodes
    expect(holes().length).toBe(4); // episodes 1 and 2 at the start, then one per later window (two of them)
  });

  test("a stuck read that lasts says its alert again every six hours until it ends", async () => {
    const { client } = hermesOf(
      () => 1n,
      () => new HermesRefused(503, false),
    );
    const cake = race();
    (cake.content as { deadlineAt: bigint }).deadlineAt = OPEN + 3n * 86_400n;
    (cake as { bookClosesAt: bigint }).bookClosesAt = OPEN + 3n * 86_400n + 3_600n;
    const t = await taskOf(cake, OPEN + 10n * M, client);
    const { said } = deduped(t);
    for (let now = OPEN + 10n * M; now <= OPEN + 10n * M + 13n * 3_600n; now += 1_800n) await at(t, now); // 13 hours
    const stuck = said.filter((a) => a.includes(":stuck:"));
    expect(stuck.map((a) => a.split(":").pop())).toEqual(["0", "1", "2"]); // at five minutes, six hours and twelve hours
  });
});
