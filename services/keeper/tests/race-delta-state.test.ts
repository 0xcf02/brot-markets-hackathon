/**
 * Purpose: `KEEPER_RACE_STATE` is never believed beyond what the chain allows (Sprint 51 delta round, lane qs; red team D3), each
 *          case turned from the reviewer's proof: a loaded frontier at or past the deadline with no touch on the chain is
 *          discarded WITH an alert and the race is read again (it once ended the scan in silence to the close); one before the
 *          race's first minute, past what the clock allows, or made for another creation of the Cake's address is discarded and
 *          logged; one in bounds is kept; a file of another program, cluster or format, or that does not parse, is ignored with a
 *          log line. The fix's absence fails each test at its named assertion.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the delta round)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { touchTasks } from "../src/race-duty";
import { loadRaceState, newScan, saveRaceState, type RaceScan } from "../src/race-state";
import { DEADLINE, hermesOf, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
const META = { program: "program", cluster: "devnet" };
/** A scan as the file hands it to the keeper: loaded, not yet checked against the Cake. */
const loaded = (frontier: bigint | null, over: Partial<RaceScan> = {}): RaceScan =>
  Object.assign(newScan(), { frontier, createdAt: OPEN, unvetted: true }, over);

async function runWith(scan: RaceScan, now = OPEN + 10n * M) {
  // Subject 0 is at its target from minute 4 on.
  const { client, asked } = hermesOf((feed, minute) => (feed === 1 && minute >= OPEN + 4n * M ? 8_100n : 1n));
  const t = await taskOf(race(), now, client);
  t.memory.race.set(t.cakeAt, scan);
  await touchTasks(t.task);
  const why = t.logs.filter((l) => l.why !== undefined).map((l) => String(l.why));
  return { t, asked, why };
}

describe("a loaded scan is checked against the Cake before its first use", () => {
  test("a frontier at the deadline with no touch on the chain is discarded with an alert, and the race is read again", async () => {
    const { t, asked, why } = await runWith(loaded(DEADLINE));
    expect(t.alerts.filter((a) => a.includes(":state:"))).toEqual([
      `race_scan_behind:${t.cakeAt}:state:${DEADLINE + 3_600n}`,
    ]);
    expect(t.details.find((d) => d.stage === "state_discarded")).toMatchObject({ runbook: "race-scan-behind" });
    expect(why).toEqual(["the frontier is at or past the deadline with no touch on the chain"]);
    expect(asked.length).toBeGreaterThan(0); // it asked for minutes (the file said all were read)
    expect(t.fake.sent.length).toBeGreaterThan(0); // and recorded the touch at minute 4 the file hid
  });

  test("a frontier before the race's first minute is discarded: no minute before the opening is asked for", async () => {
    const { asked, why } = await runWith(loaded(OPEN - 20n * M));
    expect(asked.filter((m) => m < OPEN)).toEqual([]);
    expect(why).toEqual(["the frontier is before the race's first minute"]);
  });

  test("a frontier past what the clock allows is discarded", async () => {
    const { t, asked, why } = await runWith(loaded(OPEN + 50n * M));
    expect(why).toEqual(["the frontier is past what the clock and the book allow"]);
    expect(Math.min(...asked.map(Number))).toBe(Number(OPEN));
    expect(t.alerts.filter((a) => a.includes(":state:"))).toEqual([]); // a doubt is a rescan, said in the log
  });

  test("a scan made for another creation of the Cake's address is dropped, holes with it", async () => {
    const holes = [{ from: OPEN, to: OPEN + 2n * M }];
    const { asked, why } = await runWith(loaded(OPEN + 5n * M, { createdAt: OPEN - 1_000n, holes }));
    expect(why).toEqual(["the file's scan is of another creation of this Cake"]);
    expect(asked[0]).toBe(OPEN);
  });

  test("a frontier in bounds is believed: the minutes up to it are not asked for again", async () => {
    const { asked, why } = await runWith(loaded(OPEN + 5n * M));
    expect(why).toEqual([]);
    expect(Math.min(...asked.map(Number))).toBe(Number(OPEN + 6n * M));
  });
});

describe("the state file", () => {
  const withDir = (work: (path: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), "qs51-vet-"));
    try {
      work(join(dir, "race.json"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const saved = (path: string) => {
    const scans = new Map([["cake", Object.assign(newScan(), { frontier: OPEN + 3n * M, createdAt: OPEN })]]);
    saveRaceState(path, scans, () => {}, META);
  };

  test("what was saved is loaded as a hint: the frontier, the holes and the creation, unchecked until used", () =>
    withDir((path) => {
      saved(path);
      const scan = loadRaceState(path, () => {}, META).get("cake")!;
      expect([scan.frontier, scan.createdAt, scan.unvetted]).toEqual([OPEN + 3n * M, OPEN, true]);
    }));

  test("a file of another program, cluster or format, or one that does not parse, is ignored with a log line", () =>
    withDir((path) => {
      saved(path);
      const lines: [string, Record<string, unknown>][] = [];
      const log = (e: string, f: Record<string, unknown>) => void lines.push([e, f]);
      expect(loadRaceState(path, log, { ...META, cluster: "mainnet" }).size).toBe(0);
      expect(loadRaceState(path, log, { ...META, program: "another" }).size).toBe(0);
      const file = JSON.parse(readFileSync(path, "utf8"));
      writeFileSync(path, JSON.stringify({ ...file, version: 1 }));
      expect(loadRaceState(path, log, META).size).toBe(0);
      writeFileSync(path, "{ not json");
      expect(loadRaceState(path, log, META).size).toBe(0);
      expect(lines.map(([e]) => e)).toEqual([
        "race-state-ignored",
        "race-state-ignored",
        "race-state-ignored",
        "race-state-unreadable",
      ]);
    }));
});
