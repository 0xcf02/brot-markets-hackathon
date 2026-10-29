/**
 * Purpose: the mirror of programs/brot-markets/src/math/usdc.rs (V5-PROGRAM-SPEC sections 5.13 and 5.14): whole US$ in
 *          USDC units, a USDC join's US$ value, and a creator share split between the creator and its co-creator. The
 *          vectors of tests/vectors/usdc-vectors.csv hold the two to the program, row for row.
 * Version: 0.0.1
 * Sprint:  29 (USDC and co-creators)
 */
import { USDC_PER_USD } from "../constants-v1";
import { toU64 } from "./integers";
import { bpsFloor } from "./rounding";

/** `usd × 10^6`, the USDC units of a whole-US$ amount; `MathOverflow` past u64, as the program refuses it. */
export const usdUnits = (usd: bigint): bigint => toU64(usd * USDC_PER_USD);

/** A USDC join's US$ value in micro-dollars: its amount, one unit being one micro-dollar. */
export const usdcUsdMicros = (amount: bigint): bigint => amount;

/** A creator share's two parts: the co-creator's, rounded down, and the creator's, the rest (I13). */
export type ShareSplit = { creator: bigint; coCreator: bigint };

/** `floor(share × bps ÷ 10,000)` to the co-creator, the rest to the creator; a split above 10,000 is `MathOverflow`. */
export function splitShare(share: bigint, coCreatorShareBps: number): ShareSplit {
  const coCreator = bpsFloor(share, coCreatorShareBps);
  return { creator: share - coCreator, coCreator };
}
