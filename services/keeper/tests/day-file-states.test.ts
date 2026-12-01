/**
 * Purpose: the day file's other states (Sprint 54, lane qs, the keeper's day, stage 1; design v2 R6): lost (missing, garbage, an array, another program or
 *          cluster, a newer version, no day, a read that throws), unwritable (at the first boot and later), an older version MIGRATED field by field and
 *          never lost, short lives (six crashes are no safe mode, the seventh is the word `boots`; a life of 600 s or one with the clean-stop mark adds none;
 *          a roll starts the day's again), and the real file (temporary name then rename, mode 0600). Nothing here acts: every state is a word on the day.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { emptyLanes } from "../src/call-day";
import { FILE_VERSION, nodeIo, parseDayFile, readBoot } from "../src/day-file";
import { DAY_PROPS as P } from "../src/day-props";
import { CLUSTER, D, data, life, memoryIo, PROGRAM, spend, T0 } from "./kit/day-life";

describe("lost, unwritable, migrated", () => {
  const good = () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    const a = life(io, clock);
    a.file.boot();
    spend(a.day, 50);
    a.file.stop();
    return { io, clock, text: io.text! };
  };
  const cases: [string, (t: string) => string][] = [
    ["garbage", () => "not json {"],
    ["an array", () => "[1,2]"],
    ["another program", (t) => t.replace(`"program":"${PROGRAM}"`, '"program":"other"')],
    ["another cluster", (t) => t.replace(`"cluster":"${CLUSTER}"`, '"cluster":"mainnet"')],
    ["a newer version", (t) => t.replace(`"version":${FILE_VERSION}`, `"version":${FILE_VERSION + 1}`)],
    ["no day", (t) => t.replace(/"day":\d+,/, "")],
  ];
  for (const [name, edit] of cases)
    test(`${name}: state_lost, the day counts from 0 and the file is rewritten`, () => {
      const g = good();
      g.io.text = edit(g.text);
      const b = life(g.io, g.clock);
      expect(b.file.boot()).toBe("lost");
      expect([b.day.used(), b.day.status().words]).toEqual([0, ["state_lost"]]);
      expect(parseDayFile(g.io.text!, PROGRAM, CLUSTER)?.used).toBe(0);
    });
  test("an unreadable path (the read throws) is lost, never a crash", () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    io.read = () => {
      throw new Error("EACCES");
    };
    const b = life(io, clock);
    expect(b.file.boot()).toBe("lost");
  });
  test("a write that fails is state_unwritable for the day; the count goes on and the next writes are tried", () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    const a = life(io, clock);
    a.file.boot();
    io.broken = true;
    spend(a.day, 25);
    expect(a.day.status().words).toEqual(["state_lost", "state_unwritable"]); // no file at the first boot, then a file that cannot be written
    expect(a.day.used()).toBe(25);
    io.broken = false;
    spend(a.day, 25);
    expect(data(io).used).toBe(50); // written again; the word stays until the next roll
    expect(a.day.status().words).toContain("state_unwritable");
  });
  test("an unwritable file at the BOOT says so at once", () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    io.broken = true;
    const a = life(io, clock);
    a.file.boot();
    expect(a.day.status().words.sort()).toEqual(["state_lost", "state_unwritable"]);
  });
  test("an older version is MIGRATED field by field, never lost (the stand-in version 0 holds a day, a count and a write time)", () => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    io.text = JSON.stringify({ version: 0, program: PROGRAM, cluster: CLUSTER, day: D, used: 777, writtenAtMs: T0 - 30_000 });
    const b = life(io, clock);
    expect(b.file.boot()).toBe("whole");
    expect([b.day.lanes().F, b.day.used() >= 777 + P.RESTART_PAD, b.day.status().words]).toEqual([b.day.used(), true, []]);
    expect(data(io).version).toBe(FILE_VERSION);
  });
});

describe("short lives: a life that ended with no mark within 600 s of its boot is a crash", () => {
  const crashLoop = (n: number, lifeSecs: number, mark = false) => {
    const [io, clock] = [memoryIo(), { ms: T0 }];
    let last = life(io, clock);
    last.file.boot();
    for (let i = 0; i < n; i++) {
      clock.ms += lifeSecs * 1_000;
      last.file.tick();
      if (mark) last.file.stop();
      clock.ms += 15_000; // RestartSec
      last = life(io, clock);
      last.file.boot();
    }
    return { last, io };
  };
  test("six crashes are no safe mode; the seventh is: the word `boots`", () => {
    const six = crashLoop(6, 30);
    expect([data(six.io).shortLives, six.last.day.status().words]).toEqual([6, []]);
    const seven = crashLoop(7, 30);
    expect([data(seven.io).shortLives, seven.last.day.status().words]).toEqual([7, ["boots"]]);
  });
  test("a life of 600 s or more, or one that wrote its mark (a deploy, a person's restart), adds none", () => {
    expect(data(crashLoop(8, P.SHORT_LIFE_SECS).io).shortLives).toBe(0);
    expect(data(crashLoop(8, 30, true).io).shortLives).toBe(0);
  });
  test("a roll starts the day's short lives again", () => {
    const { last, io } = crashLoop(7, 30);
    last.file.rolled();
    expect(data(io).shortLives).toBe(0);
  });
});

describe("the real file", () => {
  test("written to a temporary name and renamed, mode 0600, nothing left behind, and it parses back", () => {
    const dir = mkdtempSync(join(tmpdir(), "day-file-"));
    const path = join(dir, "nested", "keeper.day");
    nodeIo.write(path, JSON.stringify({ hello: 1 }));
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(join(dir, "nested"))).toEqual(["keeper.day"]);
    expect(nodeIo.read(join(dir, "missing"))).toBeNull();
    const text = JSON.stringify({ version: FILE_VERSION, program: PROGRAM, cluster: CLUSTER, day: D, used: 1, lanes: emptyLanes(), r: null, rAtMs: null, skewAtRollMs: null, writtenAtMs: T0, bootAtMs: T0, shortLives: 0, cleanStop: true });
    nodeIo.write(path, text);
    expect(readFileSync(path, "utf8")).toBe(text);
    expect(readBoot(text, { program: PROGRAM, cluster: CLUSTER, nowMs: T0 + 10 * 3_600_000 }).state).toBe("whole");
  });
});
