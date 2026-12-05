/**
 * Purpose: a race's `late` touch outlives its open race and reaches the stage-1 search proof (Sprint 56's fix round; coordinator and red team M1
 *          and L1): the scan holding it is kept while its pot is in review or contested, not pruned when the Cake resolves, forgotten once the pot
 *          is final; and on the chain's path, a touch refused because the book closed, the resolution, a restart (the file loaded, the proofs
 *          gone), a contest, and the completing page carries the search proof, found again from the keeper's own posted accounts. A stored `late`
 *          that fits no subject of the Cake (a subject of 10, a minute outside the race) is dropped and never throws. Fake RPC.
 * Version: 0.1.0
 * Sprint:  56 (lane qc, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ContestStage, PROGRAM_ID, Status } from "@brot/sdk/read";

import { getCakeRecordInstruction } from "../../../packages/sdk/src/idl/generated/instructions";
import { createCakeMemory } from "../src/cake-memory";
import { planPage } from "../src/pot-reread-page";
import { lateKept } from "../src/race-keep";
import { racePass } from "../src/race-pass";
import { loadRaceState, newScan, pruneScans, saveRaceState } from "../src/race-state";
import { lateFits } from "../src/race-vet";
import { touchTasks } from "../src/race-duty";
import { KEY } from "./kit/accounts";
import { feedId, hermesOf, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
const META = { program: "program", cluster: "devnet" };
const climb = (feed: number, minute: bigint) => (feed === 1 && minute >= OPEN + 10n * M ? 8_050n : 1n);
const pot = (cakeAt: string, status: number) => ({ cakeAt, pot: { status } }) as never;

describe("a late touch is kept while its pot is in review or contested", () => {
  test("pruneScans keeps a scan with a late touch for its kept pot, and forgets the rest", () => {
    const late = { subject: 0, minute: OPEN + 10n * M };
    const scans = new Map([
      ["held", Object.assign(newScan(), { late })],
      ["final", Object.assign(newScan(), { late })],
      ["plain", newScan()],
      ["open", newScan()],
    ]);
    const kept = lateKept([pot("held", Status.InReview), pot("plain", Status.Contested), pot("final", Status.Settled)]);
    expect([...kept].sort()).toEqual(["held", "plain"]);
    expect(pruneScans(scans, new Set(["open"]), kept)).toBe(true);
    expect([...scans.keys()].sort()).toEqual(["held", "open"]); // plain has no late; final's pot is final
    expect(pruneScans(scans, new Set(["open"]), kept)).toBe(false);
  });
});

describe("refused touch, resolution, restart, contest: the page carries the search proof", () => {
  test("the late touch survives the resolution's prune and a restart, and the completing page finds its proof again", async () => {
    const dir = mkdtempSync(join(tmpdir(), "qc56-kept-"));
    const path = join(dir, "race.json");
    try {
      const { client } = hermesOf(climb);
      const probe = await taskOf(race(), OPEN + 30n * M, client);
      const data = getCakeRecordInstruction(
        { cake: probe.cakeAt, owner: probe.owner, what: 3, subjects: 1, at: OPEN + 10n * M },
        { programAddress: PROGRAM_ID },
      ).data;
      const t = await taskOf(race(), OPEN + 30n * M, client, { refuse: [new Uint8Array(data ?? [])], code: 6346n });
      t.memory.persistRace = () => saveRaceState(path, t.memory.race, () => {}, META);
      await touchTasks(t.task);
      expect(t.memory.race.get(t.cakeAt)?.late).toEqual({ subject: 0, minute: OPEN + 10n * M });

      // The Cake resolves: the pot is in review and no longer open. The pass prunes the scans of Cakes no longer open, and keeps this one.
      const report = { cakes: 0, recorded: 0, resolved: 0, poolsUpdated: 0, failed: 0 };
      await racePass(t.task.deps, [], new Set(), report, lateKept([pot(t.cakeAt, Status.InReview)]));
      expect(t.memory.race.get(t.cakeAt)?.late).not.toBeNull();

      // The restart: the file is loaded, nothing else is held (no proofs).
      const fresh = createCakeMemory(loadRaceState(path, () => {}, META));
      expect(fresh.proofs.size).toBe(0);
      expect(fresh.race.get(t.cakeAt)?.late).toEqual({ subject: 0, minute: OPEN + 10n * M });

      // The contest: the page that completes the records (a race with no touch recorded has none) offers the search proof the chain still holds.
      const posted = new Uint8Array(134);
      posted[40] = 1;
      posted.set(feedId(1), 41);
      const view = new DataView(posted.buffer);
      view.setBigInt64(93, OPEN + 10n * M + 2n, true); // publishTime
      view.setBigInt64(101, OPEN + 10n * M - 1n, true); // prevPublishTime
      const rpc = {
        getProgramAccounts: () => ({
          send: async () => [
            { pubkey: KEY(15), account: { data: [Buffer.from(posted).toString("base64"), "base64"] } },
          ],
        }),
        getSignaturesForAddress: () => ({ send: async () => [] }),
      } as never;
      const at = {
        address: KEY(1),
        cakeAt: t.cakeAt,
        cake: race(),
        pot: { status: Status.Contested, contestState: ContestStage.Stage1, stageOneCursor: 0 },
      } as never;
      const plan = await planPage({ deps: null, rpc, writer: KEY(2), memory: fresh, mayPost: false }, at);
      expect(plan).toMatchObject({ proofs: [KEY(15)], proofless: false, searched: true, last: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("a late touch that fits no subject of the Cake is dropped and never throws", () => {
  const cake = race();
  const at = {
    address: KEY(1),
    cakeAt: KEY(20),
    cake,
    pot: { status: Status.Contested, contestState: ContestStage.Stage1, stageOneCursor: 0 },
  } as never;
  const none = {
    getProgramAccounts: () => ({ send: async () => [] }),
    getSignaturesForAddress: () => ({ send: async () => [] }),
  } as never;

  test("a subject of 10, a subject the Cake lacks and a minute outside the race do not fit; a touch inside it does", () => {
    expect(lateFits(cake, { subject: 0, minute: OPEN + 10n * M })).toBe(true);
    expect(lateFits(cake, { subject: 10, minute: OPEN + 10n * M })).toBe(false);
    expect(lateFits(cake, { subject: 5, minute: OPEN + 10n * M })).toBe(false); // the fixture race reads two subjects
    expect(lateFits(cake, { subject: 0, minute: OPEN - 600n })).toBe(false);
    expect(lateFits(cake, { subject: 0, minute: OPEN + 90_000n })).toBe(false);
  });

  test("planPage on a late with a subject of 10 answers without a search, where it threw before", async () => {
    const memory = createCakeMemory();
    memory.race.set(String(KEY(20)), Object.assign(newScan(), { late: { subject: 10, minute: OPEN + 10n * M } }));
    const plan = await planPage({ deps: null, rpc: none, writer: KEY(2), memory, mayPost: false }, at);
    expect(plan).toMatchObject({ proofs: [], proofless: false, searched: false, last: true });
  });
});
