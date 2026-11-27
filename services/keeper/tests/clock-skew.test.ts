/**
 * Purpose: the standing skew check (src/clock-skew.ts; Sprint 51 fix round, lane qs; wired in Sprint 52): a cluster ahead of Pyth,
 *          level, or at most 20 s behind is acceptable; one more than 20 s behind is refused with the figure; the posting delay is
 *          not skew. Wired: while a race pot's book is open, the cycle's Clock against this machine's wall clock, an alert after three
 *          cycles in a row with the cluster behind (never on one), once an hour; no race with its book open, no check at all.
 * Version: 0.2.0 (Sprint 52: wired; 0.1.0)
 * Sprint:  51 (lane qs: the fix round); 52
 */
import { describe, expect, test } from "bun:test";
import { CakeState } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { SKEW_CYCLES, SKEW_MARGIN_SECS, skewCheck, watchSkew } from "../src/clock-skew";
import { OPEN, race } from "./kit/race-fixture";

describe("the standing skew check", () => {
  test("ahead, level and a few seconds behind pass; more than the margin behind is refused", () => {
    expect(skewCheck(1_000n, 995n)).toEqual({ ok: true, behindSecs: 0n }); // the cluster ahead of Pyth
    expect(skewCheck(1_000n, 1_000n)).toEqual({ ok: true, behindSecs: 0n });
    expect(skewCheck(1_000n, 1_000n + SKEW_MARGIN_SECS)).toEqual({ ok: true, behindSecs: SKEW_MARGIN_SECS });
    const behind = skewCheck(1_000n, 1_000n + SKEW_MARGIN_SECS + 1n);
    expect(behind).toMatchObject({ ok: false, behindSecs: SKEW_MARGIN_SECS + 1n });
  });

  test("the posting delay is not skew", () => {
    expect(skewCheck(1_000n, 1_030n, 15n)).toEqual({ ok: true, behindSecs: 15n });
    expect(skewCheck(1_000n, 1_040n, 15n)).toMatchObject({ ok: false, behindSecs: 25n });
  });
});

describe("the wired skew watch", () => {
  const sayings: { kind: string; key: string; detail: Record<string, string | number> }[] = [];
  const alert = (kind: string, key: string, detail: Record<string, string | number>) =>
    void sayings.push({ kind, key, detail });
  const view = (chain: bigint, machineSecs: number | undefined) => ({
    chain: { unixTimestamp: chain },
    ...(machineSecs === undefined ? {} : { chainReadAt: machineSecs * 1_000 + 400 }),
  });
  const racing = [{ cake: race(), pot: true }];
  const NOW = OPEN + 600n; // the book is open

  test("three cycles behind by more than the margin alert once an hour; one cycle never does", () => {
    sayings.length = 0;
    const memory = createCakeMemory();
    const behind = Number(NOW + SKEW_MARGIN_SECS) + 1;
    for (let i = 0; i < SKEW_CYCLES - 1; i++) expect(watchSkew(memory, racing, view(NOW, behind), alert as never)?.ok).toBe(false);
    expect(sayings).toEqual([]);
    watchSkew(memory, racing, view(NOW, Number(NOW)), alert as never); // level again: the run of cycles starts over
    for (let i = 0; i < SKEW_CYCLES - 1; i++) watchSkew(memory, racing, view(NOW, behind), alert as never);
    expect(sayings).toEqual([]);
    watchSkew(memory, racing, view(NOW, behind), alert as never);
    expect(sayings).toHaveLength(1);
    expect(sayings[0]).toMatchObject({ kind: "clock_skew", detail: { behindSecs: 21, marginSecs: 20, runbook: "clock-skew" } });
    watchSkew(memory, racing, view(NOW + 3_700n, behind + 3_700), alert as never); // the next hour says it again
    expect(sayings.map((s) => s.key)).toEqual([`${NOW / 3_600n}`, `${(NOW + 3_700n) / 3_600n}`]);
  });

  test("a cycle the node itself read behind the signalled slot counts for nothing: a node behind is not a cluster behind", () => {
    sayings.length = 0;
    const memory = createCakeMemory();
    const behind = Number(NOW + SKEW_MARGIN_SECS) + 1;
    const lagging = { ...view(NOW, behind), behind: true };
    for (let i = 0; i < 10; i++) expect(watchSkew(memory, racing, lagging, alert as never)).toBeNull();
    expect([sayings, memory.skewRuns]).toEqual([[], 0]);
    // and it does not reset a run that is real either: two real cycles, a lagging one, then the third real one says it
    for (let i = 0; i < SKEW_CYCLES - 1; i++) watchSkew(memory, racing, view(NOW, behind), alert as never);
    watchSkew(memory, racing, lagging, alert as never);
    expect(sayings).toEqual([]);
    watchSkew(memory, racing, view(NOW, behind), alert as never);
    expect(sayings).toHaveLength(1);
    expect(String(sayings[0]!.detail.why)).toContain("behind this machine's clock");
  });

  test("a cluster at the margin, ahead or level never alerts", () => {
    sayings.length = 0;
    const memory = createCakeMemory();
    for (const machine of [Number(NOW) - 30, Number(NOW), Number(NOW + SKEW_MARGIN_SECS)])
      for (let i = 0; i < 5; i++) watchSkew(memory, racing, view(NOW, machine), alert as never);
    expect(sayings).toEqual([]);
  });

  test("no race with its book open, a closed Cake, a campaign's Cake or no reading time: no check, nothing counted", () => {
    sayings.length = 0;
    const memory = createCakeMemory();
    const way = Number(NOW) + 500;
    const cases = [
      { cakes: [], v: view(NOW, way) }, // an idle devnet
      { cakes: [{ cake: race({ state: CakeState.Resolved }), pot: true }], v: view(NOW, way) },
      { cakes: [{ cake: race(), pot: false }], v: view(NOW, way) },
      { cakes: racing, v: view(NOW, undefined) },
      { cakes: racing, v: view(race().bookClosesAt + 1n, way + 100_000) }, // the book is closed
    ];
    for (const { cakes, v } of cases)
      for (let i = 0; i < 5; i++) expect(watchSkew(memory, cakes, v, alert as never)).toBeNull();
    expect(sayings).toEqual([]);
    expect(memory.skewRuns).toBe(0);
  });
});
