/**
 * Purpose: the keeper's timing duties for kind 9 (`ClockAtLeast`), and kind 10's epoch, as tested requirements
 *          (QUESTION-FORMATS-SPEC 1.0.2 section 3.4; Sprint 46, lane qs). The program reads the Clock at resolution:
 *          YES at the first slot at or past N before the deadline D (a read after D is a tie or a NO, a tie returning
 *          everything [FD 2026-11-23, D2]); NO at the deadline's first second, before the Clock reaches N after D;
 *          kind 10 inside epoch E. Each cycle plans first (before its resolve loop): from its own batched Clock read
 *          and the pace (slot-pace.ts, clock-aim.ts) it arms every campaign whose moment falls within the horizon (five
 *          minutes [PROP]: a duty costs nothing until it fires). One timer serves every duty: it reads the Clock once
 *          for all those due, resolves the decided ones in turn (the nearest deadline first, in a queue that never
 *          blocks the reads), and re-aims the rest from what it read. A failed read or landing, or a `notYet`, retries
 *          while the duty matters (clock-aim.ts's `retryIn`); a Clock that did not move backs off to a minute. Every
 *          read counts against one budget per campaign per moment, kept across cycles; spent, the campaign goes back
 *          to the cycle. A standby whose gate is closed reads nothing.
 * Version: 0.2.0 (the fix round: one Clock read for every due duty, retries, the budget per moment, the planning
 *          first with a longer horizon, the pace's fast bound, the status; red team H3, M1, M2, M5, M6, L4, L6;
 *          coordinator L-1, L-2; diff audit M-3)
 * Sprint:  46 (the question expansion's services, lane qs)
 */
import type { ChainTime } from "@brot/sdk/read";

import type { OpenCampaign } from "./campaigns";
import { aimAt, aimPace, marginMs, momentKey, retryIn, stallDelay, stillMatters } from "./clock-aim";
import { decidable, isClockKind, untilDecidable } from "./clock-rules";
import type { AttemptResult } from "./resolve";

export type DutyDeps = {
  /** The resolve task through the keeper's landing (its dry run and send gate apply). */
  resolve: (open: OpenCampaign, seen?: ChainTime) => Promise<AttemptResult>; // `seen`: the tick's own Clock read
  /** One read of the cluster's Clock (the Clock sysvar). */
  readClock: () => Promise<ChainTime>;
  /** The measured slot time in ms, no older than `maxAgeMs`; null when unknown (the duties then aim by 200 ms). */
  pace: (maxAgeMs: number) => Promise<number | null>;
  /** How far ahead of a moment a duty is armed (five minutes [PROP], longer than any cycle). */
  horizonMs: number;
  /** Whether this keeper may act: false on a standby whose gate is closed, which then reads nothing. */
  active?: () => boolean;
  minGapMs?: number;
  /** The read budget of one campaign for one moment (40 [PROP]). */
  maxReads?: number;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  log?: (event: string, fields: Record<string, unknown>) => void;
  /** A degraded duty (a Clock that does not move, a budget spent), reported once per campaign and moment. */
  alert?: (reason: "stalled" | "budget_spent", campaign: string, detail: Record<string, string | number>) => void;
};

/** [PROP] How far ahead of a moment a duty is armed: five minutes, longer than any cycle. */
export const DUTY_HORIZON_MS = 5 * 60_000;
/** How fresh the pace must be: 10 minutes when a duty fires; 6 hours to plan. */
export const [PACE_FRESH_MS, PACE_STALE_MS] = [10 * 60_000, 6 * 3_600_000];

/** `targetAt`: when the moment is expected, from the last read and pace; a retry before it waits half the time left. */
type Duty = { open: OpenCampaign; moment: string; dueAt: number; targetAt: number; retries: number; stalls: number };
export type DutyStatus = { campaign: string; dueInMs: number; reads: number };

export type ClockDuties = {
  /** Each cycle, before its resolve loop: arms every open kind 9 or 10 campaign whose moment is within the horizon. */
  plan(open: readonly OpenCampaign[], chain: ChainTime, readAtMs: number): Promise<number>;
  /** The campaigns the duties hold now (armed or landing): the cycle leaves them alone. */
  armed(): string[];
  status(): { armed: DutyStatus[]; reads: number; landing: number };
  reads(): number;
  stop(): void;
};

export function createClockDuties(deps: DutyDeps): ClockDuties {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const [minGapMs, maxReads, active] = [deps.minGapMs ?? 400, deps.maxReads ?? 40, deps.active ?? (() => true)];
  const duties = new Map<string, Duty>();
  /** Reads spent per campaign on its current moment, kept across re-arms and cycles. */
  const spent = new Map<string, { moment: string; reads: number; alerted: boolean }>();
  const landing = new Set<string>();
  let lands: Promise<void> = Promise.resolve();
  let timer: { handle: unknown; at: number } | null = null;
  let last: { slot: bigint; at: number } | null = null;
  let totalReads = 0;

  const spend = (d: Duty) => {
    const s = spent.get(d.open.address);
    if (s && s.moment === d.moment) s.reads += 1;
    else spent.set(d.open.address, { moment: d.moment, reads: 1, alerted: false });
  };
  const left = (address: string, moment: string) => {
    const s = spent.get(address);
    return s && s.moment === moment ? maxReads - s.reads : maxReads;
  };
  const giveUp = (d: Duty, reason: "stalled" | "budget_spent", detail: Record<string, string | number>) => {
    duties.delete(d.open.address);
    const s = spent.get(d.open.address);
    if (s && !s.alerted) deps.alert?.(reason, d.open.address, detail);
    if (s) s.alerted = true;
  };
  function schedule() {
    const next = Math.min(...[...duties.values()].map((d) => d.dueAt));
    if (!Number.isFinite(next)) return;
    if (timer !== null && timer.at <= next) return;
    if (timer !== null) clearTimer(timer.handle);
    timer = { handle: setTimer(() => void tick(), Math.max(0, next - now())), at: next };
  }
  const retry = (d: Duty, chain: ChainTime | null) => {
    if (left(d.open.address, d.moment) <= 0) return giveUp(d, "budget_spent", { reads: maxReads });
    if (!stillMatters(d.open.campaign, chain)) return void duties.delete(d.open.address);
    d.dueAt = now() + retryIn(d.retries++, d.targetAt - now());
    duties.set(d.open.address, d);
  };
  /** Lands one decided campaign, in turn behind the others; a landing that did not hold retries. */
  function land(d: Duty, chain: ChainTime) {
    duties.delete(d.open.address);
    landing.add(d.open.address);
    lands = lands.then(async () => {
      let result: AttemptResult;
      try {
        result = await deps.resolve(d.open, chain);
      } catch (error) {
        result = { attempt: "failed", campaign: d.open.address as never, detail: String(error) };
      }
      landing.delete(d.open.address);
      deps.log?.("clock-duty", { campaign: d.open.address, slot: chain.slot, attempt: result.attempt });
      if (result.attempt === "notYet" || result.attempt === "failed") retry(d, chain);
      schedule();
    });
  }
  async function tick(): Promise<void> {
    timer = null;
    if (!active()) return void duties.clear();
    const due = [...duties.values()].filter((d) => d.dueAt <= now() + 50);
    due.sort((a, b) => (a.open.campaign.deadlineAt < b.open.campaign.deadlineAt ? -1 : 1));
    if (due.length === 0) return schedule();
    totalReads += 1;
    due.forEach(spend);
    let chain: ChainTime;
    try {
      chain = await deps.readClock();
    } catch {
      due.forEach((d) => retry(d, null));
      return schedule();
    }
    const stalled = last !== null && chain.slot === last.slot && now() - last.at >= 900;
    const observed =
      last !== null && chain.slot > last.slot ? (now() - last.at) / Number(chain.slot - last.slot) : null;
    if (last === null || chain.slot !== last.slot) last = { slot: chain.slot, at: now() };
    const pace = aimPace(await deps.pace(PACE_FRESH_MS).catch(() => null), observed);
    for (const d of due) {
      if (decidable(d.open.campaign, chain)) land(d, chain);
      else if (left(d.open.address, d.moment) <= 0) giveUp(d, "budget_spent", { reads: maxReads });
      else if (stalled) {
        d.dueAt = now() + stallDelay(d.stalls++);
        if (d.stalls === 3) deps.alert?.("stalled", d.open.address, { slot: chain.slot.toString() });
      } else {
        d.stalls = 0;
        const wait = untilDecidable(d.open.campaign, chain, pace) ?? 0;
        [d.targetAt, d.dueAt] = [now() + wait, now() + aimAt(wait, marginMs(d.open.campaign, chain, pace), minGapMs)];
      }
    }
    schedule();
  }

  return {
    async plan(open, chain, readAtMs) {
      if (!active()) return 0;
      const ids = new Set<string>(open.map((o) => o.address));
      for (const at of spent.keys()) if (!ids.has(at)) spent.delete(at);
      const free = (at: string) => !duties.has(at) && !landing.has(at);
      const clock = open.filter((o) => isClockKind(o.campaign.kind) && free(o.address));
      if (clock.length === 0) return 0;
      const pace = aimPace(await deps.pace(PACE_STALE_MS).catch(() => null), null);
      let armedNow = 0;
      for (const o of clock) {
        const [moment, wait] = [momentKey(o.campaign), untilDecidable(o.campaign, chain, pace)];
        if (moment === null || wait === null || left(o.address, moment) <= 0) continue;
        const ahead = wait - (now() - readAtMs);
        if (ahead > deps.horizonMs) continue;
        const dueAt = now() + (wait === 0 ? 0 : aimAt(Math.max(0, ahead), marginMs(o.campaign, chain, pace), 0));
        duties.set(o.address, { open: o, moment, dueAt, targetAt: now() + Math.max(0, ahead), retries: 0, stalls: 0 });
        armedNow += 1;
      }
      schedule();
      return armedNow;
    },
    armed: () => [...new Set([...duties.keys(), ...landing])].sort(),
    status: () => ({
      armed: [...duties.values()].map((d) => ({
        ...{ campaign: d.open.address, dueInMs: Math.max(0, d.dueAt - now()) },
        reads: maxReads - left(d.open.address, d.moment),
      })),
      reads: totalReads,
      landing: landing.size,
    }),
    reads: () => totalReads,
    stop() {
      if (timer !== null) clearTimer(timer.handle);
      timer = null;
      duties.clear();
    },
  };
}
