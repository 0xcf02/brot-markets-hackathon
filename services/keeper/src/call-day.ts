/**
 * Purpose: the keeper's DAY in RPC calls (Sprint 54, lane qs, the day's stage 1; design v2 R1, R2, R6 and R7), the count Sprint 53's call-budget.ts
 *          keeps gating until stage 2: every call on RPC A in exactly ONE lane (F the floor, W a send with a window, N a send due now with none, D
 *          duties with a date, P campaign payouts, Q the queue), `used` their sum, each call weighted (`WEIGHTS`, 1 by default) and counted BEFORE the
 *          request leaves. The floor's rate `r` is the finished cycles' F calls over their seconds, each cycle's seconds being the less of the wait the
 *          pace ASKED for and the span to the next cycle, never under the cycle's length (a send that stretches a cycle cannot lower `r`); until
 *          `RATE_CYCLES` cycles are measured (and with no stored `r` under 15 minutes old) `r` is `R_BOOT` and says it is not measured, so nothing may
 *          latch on it. The roll (day-roll.ts) moves the day on a witness and zeroes the lanes. In stage 1 NOTHING here acts: the words (`no_allowance`,
 *          `no_state`, `state_lost`, `state_stale`, `state_unwritable`, `no_roll`, `boots`) and the reserves are read by /healthz and the minute line only.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { DAY_PROPS as P, DAY_SECS } from "./day-props";
import { dayOf, nextMidnightMs, newRoll, observeHead, type RollState } from "./day-roll";
import { emptyView, resD, resP, seenOf, type DayView } from "./day-reserve";

export const LANES = ["F", "W", "N", "D", "P", "Q"] as const;
export type Lane = (typeof LANES)[number];
export type Lanes = Record<Lane, number>;
export const emptyLanes = (): Lanes => ({ F: 0, W: 0, N: 0, D: 0, P: 0, Q: 0 });
export const WORDS = ["no_allowance", "no_state", "state_lost", "state_stale", "state_unwritable", "no_roll", "boots"] as const;
export type Word = (typeof WORDS)[number];

/** What the day file keeps of the count. */
export type DaySnapshot = {
  day: number;
  used: number;
  lanes: Lanes;
  r: number | null;
  rAtMs: number | null;
  skewAtRollMs: number | null;
};

export type DayStatus = {
  day: number;
  used: number;
  allowance: number | null;
  /** `T`: the allowance less `GUARD`; null with no allowance. */
  t: number | null;
  lanes: Lanes;
  /** `r` x 86,400: the floor in calls a day at the rate now trusted, and whether it is measured. */
  floorPerDay: number;
  measured: boolean;
  resF: number;
  resD: number;
  seenD: number;
  resP: number;
  words: Word[];
};

export type CallDay = ReturnType<typeof createCallDay>;

export function createCallDay(o: {
  allowance: number | null;
  nowMs: () => number;
  cycleMs: number;
  batchMax: number;
  /** The units of a call by method (default `DAY_PROPS.WEIGHTS`, 1 for every method). */
  weights?: Readonly<Record<string, number>>;
  /** Called after every counted call with the lane and the day's new `used` (the day file's write rule). */
  onCount?: (lane: Lane, used: number) => void;
}) {
  const lanes = emptyLanes();
  let used = 0;
  // The F calls counted in this life, never zeroed by a roll and with no pad: the loop measures a cycle's F calls by it (a roll inside a cycle would
  // otherwise leave that cycle's F negative: the second review's M2).
  let fCalls = 0;
  let roll: RollState = newRoll(dayOf(o.nowMs()));
  const cycles: { f: number; s: number }[] = [];
  let stored: { r: number; atMs: number } | null = null;
  let reserves = { seenD: 0, resD: 0, resP: 0 };
  const words = new Set<Word>(o.allowance === null ? ["no_allowance"] : []);

  const rate = (nowMs: number): { r: number; measured: boolean } => {
    if (cycles.length >= P.RATE_CYCLES) {
      const [f, s] = cycles.reduce<[number, number]>(([a, b], c) => [a + c.f, b + c.s], [0, 0]);
      return { r: s > 0 ? f / s : P.R_BOOT, measured: s > 0 };
    }
    if (stored && nowMs - stored.atMs < P.R_FRESH_SECS * 1_000) return { r: stored.r, measured: true };
    return { r: P.R_BOOT, measured: false };
  };
  const secsLeft = (nowMs: number) => (nextMidnightMs(nowMs) - nowMs) / 1_000;
  const resF = (nowMs: number) => Math.ceil(rate(nowMs).r * secsLeft(nowMs));
  const rolled = () => {
    for (const lane of LANES) lanes[lane] = 0;
    used = 0;
    for (const w of ["state_stale", "state_unwritable", "state_lost", "boots"] as const) words.delete(w); // each lasts to the next midnight
  };

  return {
    count(lane: Lane, method: string) {
      const w = (o.weights ?? P.WEIGHTS)[method] ?? P.WEIGHT_DEFAULT;
      lanes[lane] += w;
      used += w;
      if (lane === "F") fCalls += w;
      o.onCount?.(lane, used);
    },
    /** A head batch's chain time (Unix seconds): the day moves forward on a witness (day-roll.ts). Returns whether it rolled. */
    observeHead(chainUnixSecs: bigint | number): boolean {
      const step = observeHead(roll, o.nowMs(), Number(chainUnixSecs) * 1_000);
      roll = step.next;
      if (step.rolled) rolled();
      if (roll.noRoll) words.add("no_roll");
      else words.delete("no_roll");
      return step.rolled;
    },
    /** A finished cycle: its F calls, the wait the pace asked for, and the span to the next cycle's start (ms). */
    cycleDone(c: { f: number; askedMs: number; spanMs: number }) {
      const s = Math.max(o.cycleMs, Math.min(c.askedMs, c.spanMs)) / 1_000;
      cycles.push({ f: c.f, s });
      if (cycles.length > P.RATE_CYCLES) cycles.shift();
      // Stored only from a MEASUREMENT: a stored `r` handed on with a fresh time, before 20 cycles, would never be measured by a keeper restarted
      // every ten minutes (the differential's M2).
      if (cycles.length >= P.RATE_CYCLES) {
        const now = rate(o.nowMs());
        if (now.measured) stored = { r: now.r, atMs: o.nowMs() };
      }
    },
    /** The reserves from a view of the chain (day-view.ts): `resD` with its `seen`, and `resP`. */
    setView(v: DayView = emptyView()) {
      const left = secsLeft(o.nowMs());
      reserves = { seenD: seenOf(v, o.batchMax), resD: resD(v, o.batchMax, left), resP: resP(v, o.batchMax) };
    },
    word: (w: Word, on = true) => void (on ? words.add(w) : words.delete(w)),
    rate: () => rate(o.nowMs()),
    resF: () => resF(o.nowMs()),
    used: () => used,
    /** The F calls counted in this life: a total no roll zeroes (the loop's per-cycle count). */
    fCalls: () => fCalls,
    lanes: (): Readonly<Lanes> => ({ ...lanes }),
    day: () => roll.day,
    allowance: o.allowance,
    snapshot(): DaySnapshot {
      return { day: roll.day, used, lanes: { ...lanes }, r: stored?.r ?? null, rAtMs: stored?.atMs ?? null, skewAtRollMs: roll.skewAtRollMs };
    },
    /** A boot's restore: the stored day's count (plus the pad) and its `r`; the day is the stored one until a witness moves it. */
    restore(s: DaySnapshot, pad: number) {
      roll = newRoll(s.day, s.skewAtRollMs);
      for (const lane of LANES) lanes[lane] = s.lanes[lane] ?? 0;
      lanes.F += pad;
      used = s.used + pad;
      if (s.r !== null && s.rAtMs !== null) stored = { r: s.r, atMs: s.rAtMs };
      if (dayOf(o.nowMs()) > s.day) {
        // A file of an earlier day is no witness: the day waits for the first head batch (design R7).
        roll = { ...roll, noRoll: true };
        words.add("no_roll");
      }
    },
    /** A fresh day with no file to restore from (nothing counted yet). */
    fresh(day = dayOf(o.nowMs())) {
      roll = newRoll(day);
    },
    status(): DayStatus {
      const now = o.nowMs();
      const { r, measured } = rate(now);
      const a = o.allowance;
      return {
        day: roll.day,
        used,
        allowance: a,
        t: a === null ? null : a - P.GUARD,
        lanes: { ...lanes },
        floorPerDay: Math.round(r * DAY_SECS),
        measured,
        resF: resF(now),
        seenD: reserves.seenD,
        resD: reserves.resD,
        resP: reserves.resP,
        words: [...words].sort(),
      };
    },
  };
}
