/**
 * Purpose: the claim's edges that the fix round closes (Sprint 53, red team L3, differential L2 and L4, coordinator L1), on fakes: the unread hour survives a cycle that did not
 *          list the pot, is the recount's own, survives a restart (a file) and ends with the pot; the claim a failed pass carried is read again; a zero measure claims 0
 *          without a read only for a price.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Status, SubjectSource } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { keepUnread, noteUnread, recountKey, UNREAD_KEEP_MS, unreadHeld } from "../src/claim-unread";
import { GUESS_FAILED, GUESS_RUNNING } from "../src/guess-plan";
import { claimKey, guessClaim, pruneClaims, type ClaimReader } from "../src/guess-radius";
import { noteCarried, withRecountClaims } from "../src/guess-recount-claim";
import type { PotAt } from "../src/pot-chain";
import type { PotStep } from "../src/pot-plan";


const [POT, CAKE] = ["SysvarC1ock11111111111111111111111111111111", "SysvarRent111111111111111111111111111111111"];
const FINAL = 1_000_000n;
const chainAt = (t: bigint) => ({ unixTimestamp: t, slot: 9n, epoch: 1n }) as never;
const potAt = (o: { state?: number; pass?: number; radius?: bigint; source?: SubjectSource; measure?: bigint } = {}): PotAt =>
  ({
    address: POT,
    cakeAt: CAKE,
    cake: {
      format: Format.Guess,
      state: CakeState.Resolved,
      subjects: [{ source: o.source ?? SubjectSource.PythPrice }],
      records: [{ measure: o.measure ?? 150n }],
      content: { opensAt: 100n, guessMin: 10_000n, guessMax: 20_000n, guessStep: 100n },
    },
    pot: {
      ...{ status: Status.InReview, voidReason: 0, finalAt: FINAL, entriesCloseAt: 1n, reviewEndsAt: FINAL, resolvedAt: FINAL - 43_200n },
      ...{ entryCount: 100, joinCount: 100, joinsTallied: 0, guessState: o.state ?? GUESS_RUNNING, guessRadius: o.radius ?? 0n },
      ...{ guess: { pass: o.pass ?? 2, entriesPassed: 0 } },
      ...{ contestState: 0, contestStageEndsAt: 0n, contestStage2Secs: 0, settleMode: 0, entriesSettled: 0, feeCollected: 0 },
      ...{ prizeSettled: 0, creatorShareSettled: 0, shareReserved: 0, prizesSettled: 0 },
    },
  }) as unknown as PotAt;
const reader = (count: { n: number }): ClaimReader => async () => (count.n++, { countMin: 10n, entries: [155n, 145n, 170n, 120n].map((guess) => ({ guess, amount: 10n })) });

describe("L3 and differential L2: the claim's unread hour", () => {
  const T = 1_000_000;
  test("a cycle that listed no Cake for the pot does not restart the hour; a pot listed and done, or absent for a day, forgets it", () => {
    const memory = createCakeMemory();
    noteUnread(memory, claimKey(POT, 100n), T);
    pruneClaims(memory, [], T + 3_000_000); // the pot was left out of this cycle's list (a null read): the counter stays
    expect(noteUnread(memory, claimKey(POT, 100n), T + 3_500_000)).toMatchObject({ count: 2, forMs: 3_500_000 });
    pruneClaims(memory, [], T + UNREAD_KEEP_MS + 10); // absent for a day: the pot is gone
    expect(unreadHeld(memory)).toEqual([]);
    noteUnread(memory, claimKey(POT, 100n), T);
    pruneClaims(memory, [{ address: POT, cake: potAt().cake as never, pot: { guessState: 3 } as never }], T + 10); // listed, confirmed: done
    expect(unreadHeld(memory)).toEqual([]);
  });

  test("the resolution's failures and the recount's are two counters", () => {
    const memory = createCakeMemory();
    const key = claimKey(POT, 100n);
    noteUnread(memory, key, T);
    noteUnread(memory, key, T + 50 * 60_000);
    expect(noteUnread(memory, recountKey(key), T + 65 * 60_000)).toMatchObject({ count: 1, forMs: 0 }); // the recount's first failure: no hour spent yet
  });

  test("a restart goes on from the hour the failures began (the counters are kept in a file beside the race state)", () => {
    const path = join(mkdtempSync(join(tmpdir(), "claims-")), "state.json.claims");
    const meta = { program: "P", cluster: "devnet" };
    const [first, logs] = [createCakeMemory(), [] as string[]];
    keepUnread(first, path, meta, (e) => void logs.push(e));
    noteUnread(first, claimKey(POT, 100n), T);
    noteUnread(first, claimKey(POT, 100n), T + 60_000);
    const second = createCakeMemory(); // the keeper restarted
    keepUnread(second, path, meta, (e) => void logs.push(e));
    expect(noteUnread(second, claimKey(POT, 100n), T + 3_000_000)).toMatchObject({ count: 3, forMs: 3_000_000 });
    const other = createCakeMemory(); // a file of another cluster is ignored
    keepUnread(other, path, { program: "P", cluster: "mainnet" }, (e) => void logs.push(e));
    expect(unreadHeld(other)).toEqual([]);
    expect(logs).toEqual(["claim-state-ignored"]);
  });
});

describe("coordinator L1 and differential L4: the claim read again, and a zero that is a value", () => {
  const rig = () => {
    const memory = createCakeMemory();
    return { memory, deps: { memory, alerter: null, log: () => {} } as never };
  };
  const recount: PotStep = { kind: "guessRecount", pot: POT as never };
  test("the claim a failed pass carried is read again by the next recount; one that is not that pass's is not", async () => {
    const { deps, memory } = rig();
    const count = { n: 0 };
    const failed = (pass: number) => potAt({ state: GUESS_FAILED, pass });
    await withRecountClaims(deps, {} as never, failed(1), [recount], 1_000, null, reader(count));
    await withRecountClaims(deps, {} as never, failed(1), [recount], 2_000, null, reader(count));
    expect(count.n).toBe(1); // cached
    noteCarried(memory, failed(2), 2); // our recount landed with the claim and started pass 2
    await withRecountClaims(deps, {} as never, failed(1), [recount], 3_000, null, reader(count));
    expect(count.n).toBe(1); // pass 1 failing again is not the pass that carried it
    await withRecountClaims(deps, {} as never, failed(2), [recount], 4_000, null, reader(count));
    expect(count.n).toBe(2); // pass 2 failed WITH the claim: it is read again
  });

  test("a measure of zero claims 0 without a read only for a price; a counter or a stamp at zero is a value, its claim is read", async () => {
    const { memory } = rig();
    const count = { n: 0 };
    const price = potAt({ measure: 0n });
    expect(await guessClaim(memory, {} as never, { address: POT as never, cake: price.cake!, opensAt: 100n }, reader(count))).toBe(0n);
    expect(count.n).toBe(0);
    const counter = potAt({ measure: 0n, source: SubjectSource.HubBurns });
    await guessClaim(memory, {} as never, { address: POT as never, cake: counter.cake!, opensAt: 100n }, reader(count));
    expect(count.n).toBe(1);
  });
});
