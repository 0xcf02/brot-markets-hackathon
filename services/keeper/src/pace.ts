/**
 * Purpose: the cluster's measured slot time, for the keeper's Clock duties (clock-duty.ts; QUESTION-FORMATS-SPEC 1.0.2
 *          section 3.4): `getRecentPerformanceSamples`, the node's last samples (one a minute each), as the total of
 *          their periods over the total of their slots. Never assumed: devnet runs about 235 ms a slot, not the 400 ms
 *          of the documentation (CLAUDE.md, "Devnet slots"). Read through a cache: at most one call per `maxAgeMs`,
 *          which the caller names per use (fresh near a duty's moment, old enough otherwise), so the budget stays
 *          flat whatever the number of campaigns.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 */
import type { SolanaRpc } from "@brot/sdk/read";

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

/** The node's last `limit` samples, read once. */
export async function measurePace(rpc: SolanaRpc, limit = 10, timeoutMs = 20_000): Promise<number | null> {
  const samples = await rpc.getRecentPerformanceSamples(limit).send({ abortSignal: AbortSignal.timeout(timeoutMs) });
  return paceOf(samples);
}

export type PaceCache = {
  /** The pace, read again when the cached one is older than `maxAgeMs` (or missing); the cached one if a read fails. */
  get(maxAgeMs: number): Promise<number | null>;
  /** RPC calls made so far, for the RPC budget's count. */
  reads(): number;
};

export function createPaceCache(read: () => Promise<number | null>, now: () => number = Date.now): PaceCache {
  let cached: { pace: number; at: number } | null = null;
  let calls = 0;
  return {
    async get(maxAgeMs) {
      if (cached !== null && now() - cached.at < maxAgeMs) return cached.pace;
      calls += 1;
      try {
        const pace = await read();
        if (pace !== null) cached = { pace, at: now() };
      } catch {
        // A failed read keeps the last pace: the duty re-reads the Clock itself before it acts.
      }
      return cached?.pace ?? null;
    },
    reads: () => calls,
  };
}
