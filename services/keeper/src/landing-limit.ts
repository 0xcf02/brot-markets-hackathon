/**
 * Purpose: the compute-unit limit a landing simulates a batch under when it holds a house opening (Sprint 56, item 10; the fix round of the
 *          whole-family reviews, red team L3). An opening's cost grows with its feed's place in the compiled list and can pass the 200,000 a
 *          transaction gets by default (SDK opening-budget.ts), but a limit is for the whole message: the default is 200,000 per instruction, so
 *          a batch under one flat 300,000 would simulate two deep openings under less than it gets without any limit and drop a healthy item.
 *          The limit is the opening's own for each house opening plus the default for each other instruction, at most the transaction's
 *          1,400,000. A batch with no house opening gets none: its default is what it was. Pure.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import type { Instruction } from "@solana/kit";
import { OPENING_COMPUTE_UNITS, openingComputeLimit } from "@brot/sdk/tx";

/** What a transaction gets for each instruction when it sets no limit, and the most it can ask for in all. */
const DEFAULT_PER_INSTRUCTION = 200_000;
const TRANSACTION_MAXIMUM = 1_400_000;

/** The instruction (last in the message, so no index moves) that sets the batch's limit, or none when no item is a house opening. */
export function openingTail(kinds: readonly string[]): Instruction[] {
  const openings = kinds.filter((kind) => kind === "houseOpen").length;
  if (openings === 0) return [];
  const units = openings * OPENING_COMPUTE_UNITS + (kinds.length - openings) * DEFAULT_PER_INSTRUCTION;
  return [openingComputeLimit(Math.min(units, TRANSACTION_MAXIMUM))];
}
