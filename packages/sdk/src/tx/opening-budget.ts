/**
 * Purpose: the compute-unit limit an opening asks for (Sprint 56, item 10 [FD 2026-12-04, "SDK pede limite + 57"]). `require_listed`
 *          (programs/brot-markets/src/feeds.rs) decodes the compiled list's hex entries one by one, so an opening's cost grows with the feed's
 *          place in the list: Surfpool measured SOL, the fourth entry, at 35,873 units, JitoSOL, the 28th, at 112,566, and gold, the last, over
 *          the 200,000 a transaction gets by default (`ProgramFailedToComplete`, "exceeded CUs meter"). An opening built by this SDK goes with a
 *          `SetComputeUnitLimit` of `OPENING_COMPUTE_UNITS`, so the cost no longer depends on which feed it names. The limit sets no price:
 *          a priority fee is the caller's own, bounded by the summary (./summary-budget.ts), and the limit alone costs nothing.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 *
 * The number is MEASURED, not guessed (tests/brot/opening-cu-feeds.test.ts, which fails when any listed feed's opening exceeds it): every feed
 * each binary lists (devnet's 18 on `target/deploy`, mainnet's 64 on `--no-default-features --features mainnet`), kinds 0 and 8, paid in SOL
 * and in USDC, LiteSVM, under a 1.4 million limit. MEASUREMENT below; the limit is the greatest of those plus the margin.
 */
import type { Instruction } from "@solana/kit";

import { COMPUTE_BUDGET_PROGRAM_ID } from "../read/constants";

/**
 * MEASUREMENT (LiteSVM, 2026-12-04, kinds 0 and 8, SOL and USDC, every listed feed, a 1.4 million limit): devnet binary, 72 openings (18 feeds),
 * greatest 91,350 (USDC, gold, the 18th), least 25,887; mainnet binary (hash 488b651f...), 128 openings (64 feeds; kind 8 never opens there),
 * greatest 228,875 (SOL, the 63rd), gold (the 64th) 226,074 in SOL and 226,583 in USDC, least 24,767. A run differs from the next by whole PDA bump
 * tries (1,500 each, a random address), so the margin is 71,125 units, 31%, about 47 extra tries: 300,000 in all, a fifth above the 200,000 default
 * that a mainnet opening on one of the last twenty or so feeds exceeds, and a fifth of the transaction's 1,400,000 maximum.
 */
export const OPENING_COMPUTE_UNITS = 300_000;

/** `SetComputeUnitLimit(units)`: the compute-budget program's instruction 2 with the limit as a little-endian u32, no accounts. */
export function openingComputeLimit(units: number = OPENING_COMPUTE_UNITS): Instruction {
  if (!Number.isInteger(units) || units < 1 || units > 1_400_000)
    throw new RangeError("a compute-unit limit is 1 to 1,400,000");
  const data = new Uint8Array(5);
  data[0] = 2;
  new DataView(data.buffer).setUint32(1, units, true);
  return { programAddress: COMPUTE_BUDGET_PROGRAM_ID, data };
}
