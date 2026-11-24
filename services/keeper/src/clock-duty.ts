/**
 * Purpose: the keeper's two timing duties for kind 9 (`ClockAtLeast`), and kind 10's epoch, as tested requirements
 *          (QUESTION-FORMATS-SPEC 1.0.2 section 3.4; Sprint 46, lane qs). The program reads the Clock at resolution:
 *          - YES: resolve at the first slot at or past N before the deadline D. A read after D cannot always place the
 *            crossing: inside the Clock's 300 s grace it records NO flagged `met_late`, and a tie, a late read across D
 *            or a read past the grace voids `MissedWindow`, everything back [FD 2026-11-23, D2];
 *          - NO: resolve at the deadline's first second, before the Clock reaches N after D;
 *          - kind 10: resolve while the cluster is in epoch E (after E the read voids `MissedWindow`).
 *          A 60 s cycle alone would be up to a minute late on either side, and polling every slot would spend the
 *          RPC's budget, so each cycle computes from its own batched Clock read and the measured pace (pace.ts) when
 *          the program will decide (clock-rules.ts), and arms one timer for any campaign whose moment falls before the
 *          next cycle, aimed 10% early. At the timer it reads the Clock once: decided, it resolves at once
 *          (resolve.ts); not yet, it re-arms at the new estimate, again early, never within 400 ms of its last read,
 *          and gives up after `maxReads` reads (the cycle still simulates it once decided). Outside the last minute
 *          before a moment it reads nothing.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 */
import type { ChainTime } from "@brot/sdk/read";

import type { OpenCampaign } from "./campaigns";
import { isClockKind, untilDecidable } from "./clock-rules";
import type { AttemptResult } from "./resolve";

export type DutyDeps = {
  /** The resolve task through the keeper's landing (its dry run and send gate apply). */
  resolve: (open: OpenCampaign) => Promise<AttemptResult>;
  /** One read of the cluster's Clock (the Clock sysvar). */
  readClock: () => Promise<ChainTime>;
  /** The measured slot time in ms, read no older than `maxAgeMs`; null when unknown. */
  pace: (maxAgeMs: number) => Promise<number | null>;
  /** A duty is armed when its moment falls within this many ms of the cycle's read (the cycle's length and a margin). */
  horizonMs: number;
  /** The shortest wait between two reads of one duty (400 ms, about two slots, in the last second before it). */
  minGapMs?: number;
  /** The most reads of one duty before it gives the campaign back to the cycle. */
  maxReads?: number;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  log?: (event: string, fields: Record<string, unknown>) => void;
};

/** How fresh the pace must be: within an hour of a moment, 10 minutes; otherwise 6 hours. */
export const PACE_FRESH_MS = 10 * 60_000;
export const PACE_STALE_MS = 6 * 3_600_000;
const NEAR_MS = 3_600_000;
/**
 * [PROP] Each timer aims this share early, so a pace measured slower than the cluster's never makes a duty late: the
 * read lands before the moment, and the next one aims again from the Clock it read, converging in a few reads.
 */
export const AIM_EARLY = 0.1;

/** When to read again, `wait` ms before the moment: early by `AIM_EARLY`, never sooner than `minGapMs`. */
export const aimAt = (wait: number, minGapMs: number): number => Math.max(minGapMs, Math.floor(wait * (1 - AIM_EARLY)));

export type ClockDuties = {
  /** Each cycle: arms a timer for every open kind 9 or 10 campaign the program will decide before the next cycle. */
  plan(open: readonly OpenCampaign[], chain: ChainTime, readAtMs: number): Promise<number>;
  /** The campaigns armed now, and the Clock reads the duties made. */
  armed(): string[];
  reads(): number;
  stop(): void;
};

export function createClockDuties(deps: DutyDeps): ClockDuties {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const [minGapMs, maxReads] = [deps.minGapMs ?? 400, deps.maxReads ?? 120];
  const timers = new Map<string, { timer: unknown; reads: number }>();
  let totalReads = 0;

  const arm = (open: OpenCampaign, ms: number, reads: number) => {
    const timer = setTimer(() => void fire(open), Math.max(0, ms));
    timers.set(open.address, { timer, reads });
  };

  async function fire(open: OpenCampaign): Promise<void> {
    const reads = (timers.get(open.address)?.reads ?? 0) + 1;
    totalReads += 1;
    try {
      const chain = await deps.readClock();
      // The pace only places the next read; whether the program decides now is the Clock's alone.
      const pace = (await deps.pace(PACE_FRESH_MS)) ?? 1_000;
      const wait = untilDecidable(open.campaign, chain, pace);
      if (wait === 0 || wait === null) {
        timers.delete(open.address);
        const result = await deps.resolve(open);
        deps.log?.("clock-duty", { campaign: open.address, slot: chain.slot, attempt: result.attempt, reads });
        // The program disagreed (its Clock had not moved yet): one more read after the gap, bounded.
        if (result.attempt === "notYet" && reads < maxReads) arm(open, minGapMs, reads);
        return;
      }
      if (reads >= maxReads) {
        timers.delete(open.address);
        deps.log?.("clock-duty-gave-up", { campaign: open.address, reads });
        return;
      }
      arm(open, aimAt(wait, minGapMs), reads);
    } catch (error) {
      timers.delete(open.address);
      deps.log?.("clock-duty-error", { campaign: open.address, detail: error instanceof Error ? error.name : "Error" });
    }
  }

  return {
    async plan(open, chain, readAtMs) {
      const clock = open.filter((o) => isClockKind(o.campaign.kind) && !timers.has(o.address));
      if (clock.length === 0) return 0;
      const stale = await deps.pace(PACE_STALE_MS);
      if (stale === null) return 0;
      const waits = clock.map((o) => ({ o, wait: untilDecidable(o.campaign, chain, stale) }));
      const near = waits.some(({ wait }) => wait !== null && wait > 0 && wait <= NEAR_MS);
      const pace = near ? await deps.pace(PACE_FRESH_MS) : stale;
      if (pace === null) return 0;
      let armedNow = 0;
      for (const { o } of waits) {
        const wait = untilDecidable(o.campaign, chain, pace);
        // Zero: the program decides now, and this cycle's own simulation resolves it.
        if (wait === null || wait === 0) continue;
        const left = wait - (now() - readAtMs);
        if (left > deps.horizonMs) continue;
        arm(o, aimAt(left, 0), 0);
        armedNow += 1;
      }
      return armedNow;
    },
    armed: () => [...timers.keys()].sort(),
    reads: () => totalReads,
    stop() {
      for (const { timer } of timers.values()) clearTimer(timer);
      timers.clear();
    },
  };
}
