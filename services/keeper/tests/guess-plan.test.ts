/**
 * Purpose: a typed guess's plan and alerts (src/guess-plan.ts, src/guess-alerts.ts, src/pot-plan.ts; Sprint 52, lane qs; lane qp's interface
 *          sections 4 to 6), on pots built field by field: before its question is final nothing is planned; while a pass runs the entries'
 *          joins are tallied in pages, and a LATER pass counts an entry already read with a tally of ZERO joins, one per entry, each once a
 *          pass; a failed pass is one `pot_guess_recount` (alone: the zero-join tallies wait for the state it writes); a confirmed pot, or one
 *          with no entry, is finalized once every join is tallied; thirty days after `resolved_at` (and after the question's final moment)
 *          an unconfirmed pot is finalized with nothing else planned; a void and a Cake not resolved are the ordinary plan's. The alerts:
 *          a second pass, the bound, the hours after the question is final and the days before the backstop, each once, none for a
 *          confirmed pot, a pot of another format or an idle cluster, and the grid's points and the program's bound of passes.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, QUESTION_CONSTANTS, Status, VoidReason } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { FINAL_MARKS_SECS, LEFT_MARKS_SECS, watchGuess } from "../src/guess-alerts";
import { gridPoints, passBound } from "../src/guess-plan";
import type { PotAt, PotEntryAt } from "../src/pot-chain";
import { planPot } from "../src/pot-plan";

const FINAL = 1_000_000n;
const LIMIT = BigInt(QUESTION_CONSTANTS.POT_FINALIZE_LIMIT_SECS); // the ordinary backstop, from the question's FINAL moment
const chainAt = (t: bigint) => ({ unixTimestamp: t, slot: 1n, epoch: 0n }) as never;
const POT = "11111111111111111111111111111112" as never;

/** A pot of the typed guess with its Cake resolved, final at FINAL, `n` entries of two joins each. */
function potOf(o: { state?: number; pass?: number; joinsTallied?: number; entries?: number; format?: number; void?: number } = {}): PotAt {
  const entries = o.entries ?? 3;
  return {
    address: POT,
    cakeAt: POT,
    cake: {
      format: o.format ?? Format.Guess,
      state: CakeState.Resolved,
      records: [{ measure: 15_000n }], // on a grid point: 51 distinct distances, 6 passes in all
      content: { guessMin: 10_000n, guessMax: 20_000n, guessStep: 100n },
    },
    pot: {
      ...{ status: Status.InReview, voidReason: o.void ?? VoidReason.None, finalAt: FINAL, entriesCloseAt: 1n, reviewEndsAt: FINAL },
      ...{ contestState: 0, contestStageEndsAt: 0n, contestStage2Secs: 0, settleMode: 0, entriesSettled: 0, feeCollected: 0 },
      ...{ prizeSettled: 0, creatorShareSettled: 0, shareReserved: 0, prizesSettled: 0 },
      ...{ entryCount: entries, joinCount: entries * 2, joinsTallied: o.joinsTallied ?? 0, resolvedAt: FINAL - 43_200n },
      ...{ guessState: o.state ?? 1, guess: { pass: o.pass ?? 1, entriesPassed: 0 } },
    },
  } as unknown as PotAt;
}
const entry = (n: number, over: { joinsTallied?: number; pass?: number } = {}): PotEntryAt =>
  ({
    address: `entry${n}` as never,
    lamports: 0n,
    entry: {
      ...{ baker: `baker${n}`, answer: 0, joinCount: 2, joinsTallied: over.joinsTallied ?? 2, pass: over.pass ?? 0 },
    },
  }) as unknown as PotEntryAt;
const kinds = (steps: { kind: string }[]) => steps.map((s) => s.kind);

describe("the plan of a typed guess's pot", () => {
  test("nothing before the question is final; the pass's pages while it runs; pages only for entries not read", () => {
    const early = potOf();
    (early.pot as { finalAt: bigint }).finalAt = 0n;
    expect(planPot(early, [entry(1, { joinsTallied: 0 })], chainAt(FINAL - 10n))).toEqual([]);
    const pass1 = potOf({ joinsTallied: 2 });
    const steps = planPot(pass1, [entry(1, { joinsTallied: 0 }), entry(2, { joinsTallied: 2, pass: 1 })], chainAt(FINAL + 5n));
    expect(steps.map((s) => (s.kind === "tally" ? [s.baker, s.from, s.to] : s.kind)) as unknown[]).toEqual([["baker1", 0, 2]]);
  });

  test("a failed pass is one recount; the next pass counts each entry once with zero joins", () => {
    const failed = potOf({ state: 2, joinsTallied: 6 });
    expect(kinds(planPot(failed, null, chainAt(FINAL + 5n)))).toEqual(["guessRecount"]);
    expect(kinds(planPot(failed, [entry(1), entry(2)], chainAt(FINAL + 5n)))).toEqual(["guessRecount"]);
    // pass 2 running: entries with pass 1 need a zero-join tally, the one already counted in pass 2 does not
    const second = potOf({ state: 1, pass: 2, joinsTallied: 6 });
    const steps = planPot(second, [entry(1, { pass: 1 }), entry(2, { pass: 2 }), entry(3, { pass: 1 })], chainAt(FINAL + 5n));
    const shown = steps.map((s) => (s.kind === "tally" ? [s.baker, s.recount === true, s.from, s.to] : s.kind));
    expect(shown as unknown[]).toEqual([
      ["baker1", true, 0, 0],
      ["baker3", true, 0, 0],
    ]);
  });

  test("a confirmed pot, or one with no entry, is finalized once every join is tallied", () => {
    expect(kinds(planPot(potOf({ state: 3, joinsTallied: 6 }), [], chainAt(FINAL + 5n)))).toEqual(["finalize"]);
    expect(kinds(planPot(potOf({ state: 1, entries: 0 }), [], chainAt(FINAL + 5n)))).toEqual(["finalize"]);
    // a confirmed pot with joins left (cannot happen: the verdict reads every entry) is tallied, not finalized
    expect(kinds(planPot(potOf({ state: 3, joinsTallied: 4 }), [entry(3, { joinsTallied: 0 })], chainAt(FINAL + 5n)))).toEqual([
      "tally",
    ]);
  });

  test("an unconfirmed pot is finalized at the backstop and nothing else is planned; before it, the passes", () => {
    const stuck = potOf({ state: 2, joinsTallied: 6 });
    expect(kinds(planPot(stuck, [entry(1)], chainAt(FINAL + LIMIT - 1n)))).toEqual(["guessRecount"]);
    expect(kinds(planPot(stuck, [entry(1)], chainAt(FINAL + LIMIT)))).toEqual(["finalize"]);
    const slow = potOf({ state: 1, joinsTallied: 0 });
    expect(kinds(planPot(slow, [entry(1, { joinsTallied: 0 })], chainAt(FINAL + LIMIT)))).toEqual(["finalize"]);
  });

  test("the backstop counts from the FINAL moment whatever the review window: a 12-hour and a 30-day window (lane qp's fix round)", () => {
    for (const window of [43_200n, BigInt(QUESTION_CONSTANTS.POT_FINALIZE_LIMIT_SECS)]) {
      const stuck = potOf({ state: 2, joinsTallied: 6 });
      (stuck.pot as { resolvedAt: bigint }).resolvedAt = FINAL - window; // the question became final `window` after the resolution
      // the old rule (30 days after the resolution) would have refunded a 30-day-window pot the moment it became final
      expect(kinds(planPot(stuck, [entry(1)], chainAt(FINAL + 10n)))).toEqual(["guessRecount"]);
      expect(kinds(planPot(stuck, [entry(1)], chainAt(FINAL + LIMIT - 1n)))).toEqual(["guessRecount"]);
      expect(kinds(planPot(stuck, [entry(1)], chainAt(FINAL + LIMIT)))).toEqual(["finalize"]);
    }
  });

  test("a void and a Cake not resolved are the ordinary plan's, never the passes'", () => {
    const voided = potOf({ void: VoidReason.UnreadableAccount, state: 2, joinsTallied: 6 });
    expect(kinds(planPot(voided, [entry(1)], chainAt(FINAL + 5n)))).not.toContain("guessRecount");
    const open = potOf({ state: 2 });
    (open.cake as { state: number }).state = CakeState.Open;
    expect(kinds(planPot(open, [entry(1)], chainAt(FINAL + 5n)))).not.toContain("guessRecount");
  });
});

describe("a typed guess's grid and alerts", () => {
  test("the points and the program's bound of passes: floor(log2(distinct distances)) after the first (the pair pass)", () => {
    expect(gridPoints(potOf().cake!)).toBe(101n);
    expect(gridPoints({ content: { guessMin: 5n, guessMax: 5n, guessStep: 1n } } as never)).toBe(0n);
    const bound = (min: bigint, max: bigint, measured: bigint | null) =>
      passBound({ content: { guessMin: min, guessMax: max, guessStep: 1n }, records: measured === null ? [] : [{ measure: measured }] } as never);
    // the grid 0..100 read at 50: 51 distances (0 to 50), floor(log2 51) = 5 after the first, 6 in all (it was ceil(log2 101) = 7 after the claimed one)
    expect(bound(0n, 100n, 50n)).toBe(5);
    expect(passBound(potOf().cake!)).toBe(5);
    // read at one end the distances are the points (101), floor(log2 101) = 6; far below the grid too
    expect([bound(1n, 101n, 1n), bound(1n, 101n, 1_000n)]).toEqual([6, 6]);
    // no measure to count the distances from: the points are the upper bound (2^20 points: 20 after the first, 21 in all)
    expect([bound(0n, 3n, null), bound(0n, 1_048_575n, null), bound(0n, 1_048_576n, null)]).toEqual([2, 20, 20]);
  });

  const said = (at: PotAt, now: bigint, seen = createCakeMemory()) => {
    const out: string[] = [];
    const details: Record<string, unknown>[] = [];
    const alerter = { alert: (k: string, key: string, d: Record<string, unknown>) => (out.push(`${k}:${key}`), details.push(d), true) };
    watchGuess({ memory: seen, alerter } as never, { pots: [at], chain: chainAt(now) } as never);
    return { out, details, seen, alerter };
  };

  test("a second pass and the bound are said once; a first pass says nothing", () => {
    expect(said(potOf({ pass: 1 }), FINAL + 10n).out).toEqual([]);
    const second = said(potOf({ pass: 2, state: 1 }), FINAL + 10n);
    expect(second.out).toEqual([`guess_pass:${POT}:extra:${(FINAL + 10n) / 86_400n}`]);
    expect(second.details[0]).toMatchObject({ stage: "extra_pass", pass: 2, bound: 5, points: 101, runbook: "guess-pass" });
    const spent = said(potOf({ pass: 8, state: 2 }), FINAL + 10n).out;
    expect(spent).toContain(`guess_pass:${POT}:bound`);
    // the bound is 6 passes in all here: the sixth failed is the last the program allows, the sixth still running is no alarm
    expect(said(potOf({ pass: 6, state: 2 }), FINAL + 10n).out).toContain(`guess_pass:${POT}:bound`);
    expect(said(potOf({ pass: 6, state: 1 }), FINAL + 10n).out).not.toContain(`guess_pass:${POT}:bound`);
    expect(said(potOf({ pass: 5, state: 2 }), FINAL + 10n).out).not.toContain(`guess_pass:${POT}:bound`);
    // each key said once
    const memory = createCakeMemory();
    said(potOf({ pass: 2 }), FINAL + 10n, memory);
    expect(said(potOf({ pass: 2 }), FINAL + 20n, memory).out).toEqual([]);
  });

  test("an unconfirmed pot is said in hours, after the question is final and before the backstop; a confirmed one never", () => {
    const at = potOf({ state: 1 });
    expect(said(at, FINAL + 3_599n).out).toEqual([]);
    expect(said(at, FINAL + FINAL_MARKS_SECS[0]!).out).toEqual([`guess_unconfirmed:${POT}:final:3600`]);
    expect(said(at, FINAL + FINAL_MARKS_SECS[3]!).out).toEqual([`guess_unconfirmed:${POT}:final:604800`]);
    const backstop = FINAL + LIMIT;
    expect(said(at, backstop - LEFT_MARKS_SECS[2]!).out).toContain(`guess_unconfirmed:${POT}:left:3600`);
    expect(said(at, backstop - LEFT_MARKS_SECS[0]! - 1n).out.filter((k) => k.includes(":left:"))).toEqual([]);
    // a 30-day review window: the backstop is 30 days after the final moment, never counted from the resolution (nothing "near" while it is not final)
    const slow = potOf({ state: 1 });
    (slow.pot as { resolvedAt: bigint }).resolvedAt = FINAL - LIMIT;
    expect(said(slow, FINAL + 10n).out.filter((k) => k.includes(":left:"))).toEqual([]);
    const notFinal = potOf({ state: 1 });
    (notFinal.pot as { finalAt: bigint; reviewEndsAt: bigint }).finalAt = 0n;
    (notFinal.pot as { reviewEndsAt: bigint }).reviewEndsAt = FINAL + 100_000_000n;
    expect(said(notFinal, 3_000_000n).out).toEqual([]); // 35 days after the resolution, still nothing near: it is not final
    expect(said(potOf({ state: 3 }), FINAL + 1_000_000n).out).toEqual([]);
    expect(said(potOf({ entries: 0 }), FINAL + 1_000_000n).out).toEqual([]);
    const other = said(potOf({ format: Format.Race }), FINAL + 1_000_000n);
    expect(other.out).toEqual([]);
  });

  test("an idle cluster (no pot) and a view with no pots say nothing and read nothing", () => {
    const out: string[] = [];
    const deps = { memory: createCakeMemory(), alerter: { alert: (k: string) => (out.push(k), true) } };
    watchGuess(deps as never, { pots: [], chain: chainAt(1n) } as never);
    watchGuess(deps as never, { chain: chainAt(1n) } as never);
    expect(out).toEqual([]);
  });
});
