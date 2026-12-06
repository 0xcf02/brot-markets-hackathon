/**
 * Purpose: a record the program refused because the book had closed (`scan.late`) survives a keeper restart (Sprint 56, lane qc; it was
 *          kept in memory only, so a restart forgot the touch the alert and the search proof of the completing page both read): both
 *          routes that set it (the touch's, race-land.ts, and the curve stamp's, race-stamps.ts) write `KEEPER_RACE_STATE`; the next process
 *          loads it and still tells the team, without reproducing the refusal; a file written before the field loads as none; a stored value
 *          that is not a subject and a minute is ignored (the rest of the scan still loads); a scan made for another creation of the Cake
 *          drops it with the frontier. The field is optional in format 2, no version bump [FD 2026-12-05, "Aceitar as três (Recomendado)"].
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DBC_PROGRAM_ID, PROGRAM_ID } from "@brot/sdk/read";

import { getCakeRecordInstruction } from "../../../packages/sdk/src/idl/generated/instructions";
import { fixtureBytes } from "../../../tests/brot/readers";
import { KEY } from "./kit/accounts";
import { cakeStampIx } from "../src/cake-ix";
import { touchTasks } from "../src/race-duty";
import { raceStamps } from "../src/race-stamps";
import { loadRaceState, newScan, saveRaceState } from "../src/race-state";
import { hermesOf, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
const META = { program: "program", cluster: "devnet" };
type T = Awaited<ReturnType<typeof taskOf>>;
const late = (t: T) => t.alerts.filter((a) => a.includes(":late:"));
const climb = (feed: number, minute: bigint) => (feed === 1 && minute >= OPEN + 10n * M ? 8_050n : 1n);

/** Writes the memory to `path` each time the keeper asks, as `cake-setup.ts` wires it. */
function persisting(t: T, path: string) {
  let saves = 0;
  t.memory.persistRace = () => (saveRaceState(path, t.memory.race, () => {}, META), void saves++);
  return () => saves;
}

describe("a late touch is kept across a restart", () => {
  const temp = (use: (path: string) => Promise<void>) => async () => {
    const dir = mkdtempSync(join(tmpdir(), "qc56-late-"));
    try {
      await use(join(dir, "race.json"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test(
    "the touch route: written when set, loaded by the next process, which tells the team again with no refusal to reproduce",
    temp(async (path) => {
      const { client } = hermesOf(climb);
      const probe = await taskOf(race(), OPEN + 30n * M, client);
      const data = getCakeRecordInstruction(
        { cake: probe.cakeAt, owner: probe.owner, what: 3, subjects: 1, at: OPEN + 10n * M },
        { programAddress: PROGRAM_ID },
      ).data;
      const t = await taskOf(race(), OPEN + 30n * M, client, { refuse: [new Uint8Array(data ?? [])], code: 6346n });
      const saves = persisting(t, path);
      await touchTasks(t.task);
      expect(late(t).length).toBe(1);
      expect(saves()).toBeGreaterThan(0);
      const loaded = loadRaceState(path, () => {}, META).get(t.cakeAt);
      expect(loaded?.late).toEqual({ subject: 0, minute: OPEN + 10n * M });

      // The restart: a keeper that refuses nothing now, and a scan that came from the file.
      const again = await taskOf(race(), OPEN + 31n * M, client);
      again.memory.race.set(again.cakeAt, loaded!);
      expect(late(again)).toEqual([]);
      await touchTasks(again.task);
      expect(late(again)).toEqual([`race_scan_behind:${again.cakeAt}:late:${OPEN + 10n * M}`]);
    }),
  );

  test(
    "the stamp route: a stamp refused because the book closed is written at once, outside the touch route's write",
    temp(async (path) => {
      const data = fixtureBytes("dbc-pool-stage0");
      new DataView(data.buffer).setUint8(308, 1);
      new DataView(data.buffer).setBigUint64(344, OPEN + 50n * M, true);
      const probe = await taskOf(race({ curves: true, targets: [0n] }), OPEN, null);
      const refuse = [new Uint8Array((await cakeStampIx(probe.cakeAt, probe.owner, 1, [KEY(24)])).data!)];
      const t = await taskOf(race({ curves: true, targets: [0n] }), OPEN + 70n * M, null, { refuse, code: 6346n });
      t.fake.held.set(String(KEY(24)), { owner: DBC_PROGRAM_ID as string, data });
      const saves = persisting(t, path);
      await raceStamps(t.task);
      expect(saves()).toBe(1);
      expect(loadRaceState(path, () => {}, META).get(t.cakeAt)?.late).toEqual({ subject: 0, minute: OPEN + 50n * M });
    }),
  );

  test(
    "an older file has no late touch; a value that is not one is ignored and the scan still loads; none is written for none",
    temp(async (path) => {
      const scans = new Map([["a", Object.assign(newScan(), { frontier: OPEN + M, createdAt: OPEN })]]);
      saveRaceState(path, scans, () => {}, META);
      const stored = JSON.parse(readFileSync(path, "utf8"));
      expect(stored.scans.a.late).toBeNull();
      const edit = (late: unknown) => {
        delete stored.scans.a.late;
        if (late !== undefined) stored.scans.a.late = late;
        writeFileSync(path, JSON.stringify(stored));
        return loadRaceState(path, () => {}, META).get("a");
      };
      for (const bad of [
        undefined,
        null,
        "x",
        [],
        [0],
        [-1, "5"],
        [0.5, "5"],
        [0, 5],
        [0, "-5"],
        [0, "5", 1],
        { subject: 0 },
      ]) {
        expect(edit(bad)?.late).toBeNull();
        expect(edit(bad)?.frontier).toBe(OPEN + M);
      }
      expect(edit([2, "1200600"])?.late).toEqual({ subject: 2, minute: 1_200_600n });
    }),
  );

  test("a scan made for another creation of the Cake loses its late touch with its frontier", async () => {
    const { client } = hermesOf(climb);
    const t = await taskOf(race(), OPEN + 30n * M, client);
    const old = Object.assign(newScan(), {
      ...{ frontier: OPEN + 5n * M, createdAt: OPEN + 999n, unvetted: true },
      late: { subject: 0, minute: OPEN + 3n * M },
    });
    t.memory.race.set(t.cakeAt, old);
    await touchTasks(t.task);
    expect(old.late).toBeNull();
    expect(late(t)).toEqual([]);
  });
});
