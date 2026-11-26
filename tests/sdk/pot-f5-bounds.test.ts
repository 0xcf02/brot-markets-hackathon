/**
 * Purpose: a range includes its lower bound and excludes its upper one, against the binary (QUESTION-FORMATS-SPEC 1.0.5 sections
 *          6.5 and 7.8; Sprint 50): `potRangeOf` is the program's winner at each bound from both sides, on a price (a baseline is
 *          refused by `buildPotRecord` and by the program; the measure is recorded with `buildPotRecord`) and on the Clock (a
 *          baseline in E and a measure in E + 1, the Clock sysvar as the proof, at an average slot time one millisecond under
 *          each bound and at it). Needs the SBF build. Filter: `bun test tests/ -t "a range includes its lower bound"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { cakeRecordIx, minuteOf, proofsAt } from "../brot/questions-cake-flow";
import { clockAt, E0, firstSlot } from "../brot/questions-clock-kit";
import { FIXTURE, ask, openPot, PotFormat, potWorld, readPot } from "../brot/questions-pot-kit";
import { expectError, expectOk, send, setTime } from "../brot/setup";
import { BOUNDS, cakeOf, clockPot, EPOCH_SECS, joinPotAt, readClockStart } from "./pot-f5-support";

describe("a range includes its lower bound", () => {
  test("potRangeOf is the program's winner at each bound, on a price (a baseline refused) and on the Clock", async () => {
    const bounds = [400n, 500n, 600n];
    for (const [i, b] of BOUNDS.entries()) {
      for (const price of [b - 1n, b]) {
        const w = await potWorld({ formats: 0b1111 });
        const a = ask(w, { feeds: ["SOL"], format: PotFormat.Ranges, answerCount: 4, values: BOUNDS });
        const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
        expectOk(at.sent);
        expectOk(await joinPotAt(w, at));
        const cake = cakeOf(w, at.cake);
        // No baseline on a level question: the builder refuses it, and so does the program.
        await expect(T.buildPotRecord({ pot: at.pot, cake, what: "baseline" })).rejects.toThrow("no baseline");
        const opens = readPot(w, at.pot).opens_at as bigint;
        const early = await proofsAt(w, minuteOf(opens), [[FIXTURE.SOL, price]]);
        expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 0, 0b1, early)]), "BadInstructionData");
        const deadline = readPot(w, at.pot).deadline_at as bigint;
        setTime(w.client, deadline + 30n);
        const proofs = await proofsAt(w, minuteOf(deadline), [[FIXTURE.SOL, price]]);
        const record = await T.buildPotRecord({ pot: at.pot, cake, what: "measure", proofs });
        expect(T.summarizeInstructions([record], { context: { cluster: "devnet" } }).items[0]!.trusted).toBe(true);
        expectOk(await send(w, [record]));
        expectOk(await send(w, [await T.buildCakeResolve({ owner: at.pot, pot: true })]));
        const done = cakeOf(w, at.cake);
        const winner = R.potRangeOf(done, price);
        expect([price, done.winners, winner]).toEqual([price, 1 << (price >= b ? i + 1 : i), price >= b ? i + 1 : i]);
      }
    }
    for (const [i, b] of bounds.entries()) {
      for (const dur of [b * 432n - 1n, b * 432n]) {
        const { w, at } = await clockPot(bounds);
        const cake0 = cakeOf(w, at.cake);
        const start = readClockStart(w);
        const e1 = start + EPOCH_SECS;
        clockAt(w, { slot: firstSlot(E0 + 1n) + 10n, epoch: E0 + 1n, unix: e1 + 4n, start: e1 });
        const base = await T.buildPotRecord({ pot: at.pot, cake: cake0, what: "baseline" });
        expect(base.accounts!.at(-1)!.address).toBe(R.CLOCK_SYSVAR_ID);
        expect(T.summarizeInstructions([base], { context: { cluster: "devnet" } }).items[0]!.trusted).toBe(true);
        expectOk(await send(w, [base]));
        clockAt(w, { slot: firstSlot(E0 + 2n) + 10n, epoch: E0 + 2n, unix: e1 + dur + 4n, start: e1 + dur });
        expectOk(await send(w, [await T.buildPotRecord({ pot: at.pot, cake: cake0, what: "measure" })]));
        expectOk(await send(w, [await T.buildCakeResolve({ owner: at.pot, pot: true })]));
        const done = cakeOf(w, at.cake);
        const measure = done.records[0]!.measure;
        expect([dur, measure, done.winners]).toEqual([
          dur,
          dur >= b * 432n ? b : b - 1n,
          1 << R.potRangeOf(done, measure)!,
        ]);
        expect(R.potRangeOf(done, measure)).toBe(dur >= b * 432n ? i + 1 : i);
      }
    }
  });
});
