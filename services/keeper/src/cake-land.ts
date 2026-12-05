/**
 * Purpose: lands a fixed sequence of transactions for the Cake's duties (Sprint 47, lane qs): Pyth's posting steps,
 *          a record, a pool's update, kind 19's resolution pair. Unlike landing.ts's `landItems`, which drops a failing
 *          instruction and sends the rest, a step here is all or nothing and the sequence stops at the first step
 *          the program refuses or the cluster does not land: a `post_update` without its verified VAA, or a record
 *          without its posted proof, would be paid for nothing. Each step is simulated first (its refusal named),
 *          then sent with the compute limit and priority fee of landing.ts, through the gated send path. A dry run
 *          stops after the first simulation: later steps would read accounts the earlier ones create.
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import type { Instruction } from "@solana/kit";
import { simulate } from "@brot/sdk/tx";

import type { TaskKind } from "./budget";
import type { Lane } from "./call-day";
import { onLane } from "./day-wire";
import { sendPassing, type LandingContext } from "./landing";
import { buildMessage } from "./send";

export type StepsResult =
  | { ok: true; landed: number; signatures: string[] }
  | { ok: false; landed: number; signatures: string[]; at: number; refusal: string | null; detail: string };

const plain = (_: string, value: unknown) => (typeof value === "bigint" ? value.toString() : value);

/** Sprint 54: the lane a Cake send rides, by its kind (cakeResolve and poolUpdate are W until stage 2 writes the table of N). */
const LANE_OF: Partial<Record<TaskKind, Lane>> = { cakeResolve: "W", poolUpdate: "W", cakeRecord: "D", pythPost: "D", priceReclaim: "D", cakeRelease: "Q" };

/**
 * Lands `steps` in order (each one transaction); `wouldSend` in a dry run, after the first step's simulation. `lane` WINS over the kind's: a caller with a
 * lane of its own (the F9 crossing's record, W: its window is timed to a slot and never waits) says it; without one the kind decides (Sprint 54 fix round).
 */
export async function landSteps(
  landing: LandingContext,
  kind: TaskKind,
  key: string,
  steps: readonly Instruction[][],
  lane?: Lane,
): Promise<StepsResult | { ok: "wouldSend"; refusal: null }> {
  const to = lane ?? LANE_OF[kind];
  const ctx = to ? onLane(landing, to) : landing;
  const signatures: string[] = [];
  for (const [at, ixs] of steps.entries()) {
    const sim = await simulate(ctx.rpc, await buildMessage(ctx.rpc, ctx.payer, [...ixs]));
    if (!sim.ok) {
      const detail = sim.errorName ?? `simulation failed: ${JSON.stringify(sim.err ?? null, plain)}`;
      return { ok: false, landed: at, signatures, at, refusal: sim.errorName ?? null, detail };
    }
    if (ctx.dryRun) return { ok: "wouldSend", refusal: null };
    const items = ixs.map((ix, i) => ({ key: `${key}:${at}:${i}`, kind, ix }));
    const landed = await sendPassing(ctx, items, sim);
    if (!landed.ok) return { ok: false, landed: at, signatures, at, refusal: null, detail: landed.error };
    signatures.push(landed.signature);
  }
  return { ok: true, landed: steps.length, signatures };
}
