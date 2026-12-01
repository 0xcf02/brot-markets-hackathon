/**
 * Purpose: the keeper's day file (Sprint 54, lane qs, the day's stage 1; design v2 R6 and the second red team's N8): the boot's write before any call,
 *          `writtenAtMs` and its pad, the writes (every 25 calls, the minute's timer, a roll, SIGTERM) and a file stale (no clean-stop mark, older than 120
 *          s, today) or of an earlier day. N8:
 *          a clean stop writes a mark and a file with the mark is never stale at the next boot whatever its age inside the same UTC day (a two-minute
 *          stop; a reboot hours later); only a file with no mark is judged by its age. Nothing here acts: every state is a word on the day. The other
 *          states of the file (lost, unwritable, migrated, short lives, the real file) are in day-file-states.test.ts.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";

import { DAY_MS, DAY_PROPS as P } from "../src/day-props";
import { D, data, life, memoryIo, spend, T0 } from "./kit/day-life";

describe("the boot", () => {
  test("a first install: no file is `lost` (Q would wait), the day starts at 0 and the file is written before any call", () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    const { day, file } = life(io, clock);
    expect(file.boot()).toBe("lost");
    expect([day.used(), day.status().words, io.writes, data(io).used, data(io).bootAtMs]).toEqual([0, ["state_lost"], 1, 0, T0]);
  });
  test("a whole file: the count is restored plus the pad (25 and max(r, R_BOOT) for the gap since the last write), and written again", () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    let a = life(io, clock);
    a.file.boot();
    spend(a.day, 100);
    clock.ms = T0 + 90_000; // killed with no mark, 90 s after its last write
    a.file.tick();
    clock.ms = T0 + 90_000 + 100_000; // restarted 100 s later (under STALE_SECS)
    const b = life(io, clock);
    expect(b.file.boot()).toBe("whole");
    const gap = 100; // seconds since the last write (the minute's timer wrote at T0 + 90 s)
    const pad = P.RESTART_PAD + Math.ceil(P.R_BOOT * gap);
    expect([b.day.used(), b.day.lanes().F, b.day.status().words]).toEqual([100 + pad, 100 + pad, []]);
    expect(data(io).used).toBe(100 + pad); // written at boot, before any call
  });
  test("the writes: every 25 counted calls, the minute's timer, a roll, SIGTERM's mark", () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    const a = life(io, clock);
    a.file.boot();
    spend(a.day, 24);
    expect(io.writes).toBe(1);
    spend(a.day, 1);
    expect([io.writes, data(io).used]).toEqual([2, 25]);
    clock.ms += 59_000;
    a.file.tick();
    expect(io.writes).toBe(2);
    clock.ms += 1_000;
    a.file.tick();
    expect(io.writes).toBe(3);
    a.file.rolled();
    expect(io.writes).toBe(4);
    a.file.stop();
    expect([io.writes, data(io).cleanStop]).toEqual([5, true]);
  });
});

describe("N8: a clean stop is never stale, whatever its age inside the same UTC day", () => {
  for (const [name, secs] of [["a two-minute stop", 120], ["a stop of three minutes", 180], ["a reboot six hours later", 6 * 3_600]] as const)
    test(`${name}: the mark spares it; the pad is 25 (the process made no call in the gap)`, () => {
      const [io, clock] = [memoryIo(), { ms: T0 }];
      const a = life(io, clock);
      a.file.boot();
      spend(a.day, 400);
      a.file.stop();
      clock.ms += secs * 1_000;
      const b = life(io, clock);
      expect(b.file.boot()).toBe("whole");
      expect([b.day.used(), b.day.status().words]).toEqual([400 + P.RESTART_PAD, []]);
    });
  test("the same stop with NO mark (a kill) older than STALE_SECS is state_stale; 120 s exactly is not", () => {
    for (const [secs, state] of [[120, "whole"], [121, "stale"]] as const) {
      const [io, clock] = [memoryIo(), { ms: T0 }];
      const a = life(io, clock);
      a.file.boot();
      spend(a.day, 400);
      clock.ms += 500_000; // the life ran on (a long life: not a crash)...
      a.file.tick();
      clock.ms += secs * 1_000; // ...and was killed `secs` after its last write
      const b = life(io, clock);
      expect(b.file.boot()).toBe(state);
      expect(b.day.status().words).toEqual(state === "stale" ? ["state_stale"] : []);
    }
  });
  test("a stale file's count is still restored with its pad (the word shuts nothing in stage 1)", () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    const a = life(io, clock);
    a.file.boot();
    spend(a.day, 400);
    clock.ms += 600_000;
    a.file.tick();
    clock.ms += 5_000_000;
    const b = life(io, clock);
    b.file.boot();
    expect(b.day.used()).toBeGreaterThan(400 + P.RESTART_PAD);
  });
  test("a file of an EARLIER day is no witness: its count stays, the day does not roll, `no_roll` says so, and it is never stale", () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    const a = life(io, clock);
    a.file.boot();
    spend(a.day, 300);
    a.file.stop();
    clock.ms = (D + 1) * DAY_MS + 60_000; // the next day, nothing has seen the chain yet
    const b = life(io, clock);
    expect(b.file.boot()).toBe("whole");
    expect([b.day.day(), b.day.status().words, b.day.used()]).toEqual([D, ["no_roll"], 300 + P.RESTART_PAD]);
  });
});
