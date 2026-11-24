/**
 * Purpose: the cluster's measured slot time, for the keeper's Clock duties (clock-duty.ts; QUESTION-FORMATS-SPEC 1.0.2
 *          section 3.4): `getRecentPerformanceSamples`, the node's last samples (one a minute each), as the total of
 *          their periods over the total of their slots. Never assumed: devnet runs about 235 ms a slot, not the 400 ms
 *          of the documentation (CLAUDE.md, "Devnet slots"). Clamped to the program's own bounds, `CLOCK_MIN_SLOT_MS`
 *          (200) and `CLOCK_MAX_SLOT_MS` (1,000). Read through a cache: at most one call per `maxAgeMs`, which the
 *          caller names per use; a failed or empty read is cached too, for `FAILED_TTL_MS`, so an unreadable pace is
 *          never asked for every cycle; one read in flight serves every caller.
 * Version: 0.2.0 (the fix round: the clamp, the failure cached and reported, one read in flight; red team M5, diff
 *          audit L-3)
 * Sprint:  46 (the question expansion's services, lane qs)
 *
 * The duties never stop for want of a pace: unknown, they aim by the fast bound (`PACE_FAST_MS`), which only makes a
 * read early. `onProblem` reports an unreadable pace, or one outside the bounds, once per state change.
 */
import { QUESTION_CONSTANTS, type SolanaRpc } from "@brot/sdk/read";

/** The program's pace bounds (constants/questions.rs): the fastest and the slowest slot it accepts. */
export const PACE_FAST_MS = QUESTION_CONSTANTS.CLOCK_MIN_SLOT_MS;
export const PACE_SLOW_MS = QUESTION_CONSTANTS.CLOCK_MAX_SLOT_MS;
/** How long a failed or empty read is kept before the next one is tried. */
export const FAILED_TTL_MS = 10 * 60_000;

/** Milliseconds a slot over `samples` (each with its slots and its period in seconds); null with nothing to divide. */
export function paceOf(samples: readonly { numSlots: bigint | number; samplePeriodSecs: number }[]): number | null {
  let slots = 0;
  let seconds = 0;
  for (const s of samples) {
    slots += Number(s.numSlots);
    seconds += s.samplePeriodSecs;
  }
  return slots > 0 && seconds > 0 ? (seconds * 1_000) / slots : null;
}

/** A pace inside the program's bounds. */
export const clampPace = (ms: number): number => Math.min(PACE_SLOW_MS, Math.max(PACE_FAST_MS, ms));

/** The node's last `limit` samples, read once. */
export async function measurePace(rpc: SolanaRpc, limit = 10, timeoutMs = 20_000): Promise<number | null> {
  const samples = await rpc.getRecentPerformanceSamples(limit).send({ abortSignal: AbortSignal.timeout(timeoutMs) });
  return paceOf(samples);
}

export type PaceCache = {
  /** The pace, clamped, read again when the cached answer is older than `maxAgeMs`; null while none is known. */
  get(maxAgeMs: number): Promise<number | null>;
  /** RPC calls made so far, for the RPC budget's count. */
  reads(): number;
};

export type PaceProblem = "unreadable" | "out_of_bounds";

export function createPaceCache(
  read: () => Promise<number | null>,
  now: () => number = Date.now,
  onProblem?: (problem: PaceProblem, detail: Record<string, string | number>) => void,
): PaceCache {
  let known: { pace: number; at: number } | null = null;
  let failedAt: number | null = null;
  let reported: PaceProblem | null = null;
  let inFlight: Promise<number | null> | null = null;
  let calls = 0;
  const report = (problem: PaceProblem | null, detail: Record<string, string | number> = {}) => {
    if (problem !== null && problem !== reported) onProblem?.(problem, detail);
    reported = problem;
  };
  async function refresh(): Promise<number | null> {
    calls += 1;
    try {
      const measured = await read();
      if (measured === null) throw new Error("no sample");
      const pace = clampPace(measured);
      report(pace === measured ? null : "out_of_bounds", { measured: Math.round(measured), used: pace });
      known = { pace, at: now() };
      failedAt = null;
    } catch (error) {
      failedAt = now();
      report("unreadable", { error: error instanceof Error ? error.name : "Error" });
    }
    return known?.pace ?? null;
  }
  return {
    async get(maxAgeMs) {
      if (known !== null && now() - known.at < maxAgeMs) return known.pace;
      if (failedAt !== null && now() - failedAt < FAILED_TTL_MS) return known?.pace ?? null;
      inFlight ??= refresh().finally(() => (inFlight = null));
      return inFlight;
    },
    reads: () => calls,
  };
}
