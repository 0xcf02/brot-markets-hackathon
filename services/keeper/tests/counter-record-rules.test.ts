/**
 * Purpose: a Cake's counter subjects in the keeper's rules and duty, pure (Sprint 55, lane qs; QUESTION-FORMATS-SPEC 1.0.6 section 3.4, held to
 *          `cakes/record_counters.rs` and `outcome.rs` `lapsed`): a counter's baseline is read at birth, so only its measure is ever missing;
 *          the measure's window is half open, `[deadline, deadline + counter grace)` (due at the deadline's own second, lapsed AT deadline + grace,
 *          the SDK's `cakeLapsed`); the Cake is decidable once the measure is made or the window lapsed, never before; a pot waiting on it is
 *          quiet until two minutes before the deadline, hot while the record is due, and quiet again while the record's own back-off runs
 *          (`counterrec:`). The duty sends nothing for a Cake that mixes a counter with another source, and nothing before the window.
 * Version: 0.1.0
 * Sprint:  55 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { cakeLapsed, Format, Status, SubjectSource, type ChainTime } from "@brot/sdk/read";

import { counterTasks } from "../src/cake-counter-duty";
import { allCounters, isCounterSource } from "../src/cake-counters";
import { createCakeMemory } from "../src/cake-memory";
import { bit, cakeDecidable, missingRecords } from "../src/cake-rules";
import type { PotAt } from "../src/pot-chain";
import { NEAR_SECS, potTurn } from "../src/pot-pace";
import { potWaiting } from "../src/pot-waiting";
import { cake, D } from "./kit/cake-fixture";

const GRACE = 300n;
const [DAMM, CLMM, VAULT] = [SubjectSource.DammV2Fees, SubjectSource.ClmmFees, SubjectSource.KaminoVaultFees];
/** Two counters, their baselines recorded at birth (bits 0 and 2), as the program leaves them. */
const born = (sources = [DAMM, DAMM], extra = {}) => cake({ sources, recorded: bit(0, 0) | bit(1, 0), format: Format.Duel, ...extra });
const rows = (c = born(), now = D) => missingRecords(c, now, 0n).map((m) => [m.subject, m.what, m.window]);
const chainAt = (t: bigint) => ({ unixTimestamp: t, slot: 9n, epoch: 1n }) as unknown as ChainTime;

describe("the counter sources", () => {
  test("sources 6, 8 and 11 are counters, no other is (7 stays closed; 9, 10 and 12 serve no Cake question)", () => {
    for (const s of Object.values(SubjectSource).filter((v): v is number => typeof v === "number"))
      expect(isCounterSource(s)).toBe(s === DAMM || s === CLMM || s === VAULT);
    expect([allCounters(born([DAMM, CLMM, VAULT])), allCounters(born([DAMM, SubjectSource.PythPrice]))]).toEqual([true, false]);
  });
});

describe("a counter's measure window is [deadline, deadline + grace)", () => {
  test("later before the deadline, due at its own second, due to the last second, lapsed at deadline + grace: the SDK's cakeLapsed agrees on every second", () => {
    const c = born();
    expect(rows(c, D - 1n)).toEqual([[0, 1, "later"], [1, 1, "later"]]);
    expect(rows(c, D)).toEqual([[0, 1, "due"], [1, 1, "due"]]);
    expect(rows(c, D + GRACE - 1n).map((r) => r[2])).toEqual(["due", "due"]);
    expect(rows(c, D + GRACE).map((r) => r[2])).toEqual(["lapsed", "lapsed"]);
    for (const t of [D - 1n, D, D + 1n, D + GRACE - 1n, D + GRACE, D + GRACE + 1n])
      expect(missingRecords(c, t, 0n)[0]!.window === "lapsed").toBe(cakeLapsed(c, DAMM, "measure", t, 0n));
    expect(missingRecords(c, D, 0n)[0]).toMatchObject({ at: D, lastAt: D + GRACE - 1n });
  });

  test("the grace is the Cake's own copy (a 120 s grace lapses at 120 s)", () => {
    expect(rows(born([DAMM, DAMM], { counterGraceSecs: 120 }), D + 119n)[0]![2]).toBe("due");
    expect(rows(born([DAMM, DAMM], { counterGraceSecs: 120 }), D + 120n)[0]![2]).toBe("lapsed");
  });

  test("a made measure is no longer missing; the baseline is never missing once born", () => {
    const made = born([DAMM, DAMM], { recorded: 0b1111 });
    expect(rows(made, D + 5n)).toEqual([]);
  });

  test("decidable only once the measure is made or the window lapsed (never earlier, never by the baselines alone)", () => {
    const c = born();
    for (const t of [D - 1n, D, D + GRACE - 1n]) expect(cakeDecidable(c, t, 0n, true)).toBe(false);
    expect(cakeDecidable(c, D + GRACE, 0n, true)).toBe(true);
    expect(cakeDecidable(born([DAMM, DAMM], { recorded: 0b1111 }), D, 0n, true)).toBe(true);
  });
});

const pot = (c = born()): PotAt =>
  ({
    address: "P",
    cakeAt: "C",
    pot: { status: Status.Open, voidReason: 0, finalAt: 0n, entriesCloseAt: 0n, reviewEndsAt: 0n, reviewWindowSecs: 0 },
    cake: { ...c, records: [], bookClosesAt: 0n },
  }) as unknown as PotAt;

describe("a pot waiting on a counter record, on the clock", () => {
  test("quiet until two minutes before the deadline, hot while the record is due", () => {
    expect(potTurn(pot(), chainAt(D - 1_000n))).toEqual({ hot: false, work: false, turn: D - NEAR_SECS, rereadMs: 60_000 });
    expect(potTurn(pot(), chainAt(D - NEAR_SECS)).turn === null).toBe(true);
    expect(potTurn(pot(), chainAt(D + 5n)).hot).toBe(true);
  });

  test("the record in its own back-off (`counterrec:`) is waiting, not hot, until the retry; with none it is a try due", () => {
    const memory = createCakeMemory();
    let ms = 1_000_000;
    const waiting = potWaiting({ memory, price: null, backstopOnly: false } as never, () => ms);
    expect(waiting(pot(), chainAt(D + 5n))).toBeNull(); // a try is due
    memory.failed("counterrec:C", ms);
    expect(waiting(pot(), chainAt(D + 5n))).toBe(D + 5n + 60n);
    expect(potTurn(pot(), chainAt(D + 5n), waiting).hot).toBe(false);
    ms += 61_000;
    expect(waiting(pot(), chainAt(D + 66n))).toBeNull(); // the back-off is over: a try is due again
  });
});

describe("the duty sends nothing it should not", () => {
  const task = (c: ReturnType<typeof born>, now: bigint) => {
    const logs: string[] = [];
    const landing = new Proxy({}, { get: () => (() => { throw new Error("nothing is sent"); }) });
    return {
      logs,
      t: {
        deps: { memory: createCakeMemory(), log: (e: string) => void logs.push(e) },
        landing, campaign: "Camp", cakeAt: "Cake", cake: c, nowMs: 1, report: { failed: 0 }, alert: () => {},
        missing: missingRecords(c, now, 0n),
      } as never,
    };
  };
  test("before the window and for a made record: no send; a Cake that mixes a counter with a price is logged and left alone", async () => {
    for (const [c, now] of [[born(), D - 1n], [born([DAMM, DAMM], { recorded: 0b1111 }), D + 5n]] as const) {
      const x = task(c, now);
      expect(await counterTasks(x.t)).toBe(0);
    }
    const mixed = task(born([DAMM, SubjectSource.PythPrice]), D + 5n);
    expect(await counterTasks(mixed.t)).toBe(0);
    expect(mixed.logs).toEqual(["cake-counter-mixed"]);
  });
});
