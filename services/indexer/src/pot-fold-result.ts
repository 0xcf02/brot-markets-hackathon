/**
 * Purpose: what a folded opening says of its phase and its result (pot-fold.ts re-exports each; moved out of it in Sprint 51 to
 *          keep it under 200 lines): the phase the acts say (never a clock), the winning answers' indexes (the snapshot's once
 *          taken, else the Cake's; empty on a void; null before either), the snapshot's mode and a void's reason as their names.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot); 51
 */
import { CakeState, PotSettleMode, VoidReason } from "@brot/sdk/read";

import type { PotPhase } from "./api/pot-shapes";
import type { Facts } from "./pot-fold";

/** The phase the acts say. */
export function phaseOf(f: Facts): PotPhase {
  if (f.closed) return "closed";
  if (f.finalized || f.cancelled) return "settling";
  if (f.final) return "final";
  if (f.contested) return "contested";
  return f.resolved ? "in_review" : "open";
}

/** The winning answers' indexes: the snapshot's once taken, else the Cake's; empty on a void; null before either. */
export function winnersOf(f: Facts): number[] | null {
  const bits = f.finalized?.winners ?? (f.resolved?.data.state === CakeState.Resolved ? f.resolved.data.winners : null);
  if (f.voided !== VoidReason.None && !f.cancelled) return [];
  if (bits === null) return f.resolved?.data.state === CakeState.Void ? [] : null;
  return Array.from({ length: f.opened.answerCount }, (_, i) => i).filter((i) => ((bits >> i) & 1) === 1);
}

export const modeOf = (f: Facts): string | null =>
  f.finalized ? (PotSettleMode[f.finalized.settleMode] ?? null) : null;
export const voidOf = (f: Facts): string | null =>
  f.voided === VoidReason.None ? null : (VoidReason[f.voided] ?? null);
