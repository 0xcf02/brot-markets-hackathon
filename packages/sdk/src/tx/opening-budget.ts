/**
 * Purpose: the compute-unit limit an opening asks for (Sprint 56, item 10 [FD 2026-12-04, "SDK pede limite + 57"]). Before Sprint 57's
 *          A3, `require_listed` (programs/brot-markets/src/feeds.rs) decoded the compiled list's hex entries one by one, so an opening's cost
 *          grew with the feed's place in the list: Surfpool measured SOL, the fourth entry, at 35,873 units, JitoSOL, the 28th, at 112,566, and
 *          gold, the last, over the 200,000 a transaction gets by default (`ProgramFailedToComplete`, "exceeded CUs meter"). Since A3 the list is
 *          compile-time bytes and a binary search, and the greatest opening measures 45,010 on mainnet, so the cost no longer depends on which
 *          feed an opening names. An opening built by this SDK still goes with a `SetComputeUnitLimit` of `OPENING_COMPUTE_UNITS`. The limit sets no price:
 *          a priority fee is the caller's own, bounded by the summary (./summary-budget.ts), and the limit alone costs nothing.
 * Version: 0.1.2 (Sprint 57: the measurement after A3, comments only; 0.1.1, the credit and the house opening measured, a wider greatest)
 * Sprint:  56 (lane qc); 57 (lane qp)
 *
 * The number is MEASURED, not guessed (tests/brot/opening-cu-feeds.test.ts, which fails when any listed feed's opening exceeds it): every feed
 * each binary lists (devnet's 18 on `target/deploy`, mainnet's 64 on `--no-default-features --features mainnet`), kinds 0 and 8, opened paid,
 * with a credit and by the house, in SOL and in USDC, LiteSVM, under a 1.4 million limit. MEASUREMENT below; the limit is the greatest of those plus the margin.
 */
import type { Instruction } from "@solana/kit";

import { COMPUTE_BUDGET_PROGRAM_ID } from "../read/constants";

/**
 * MEASUREMENT (LiteSVM, 2026-12-04, kinds 0 and 8, SOL and USDC, every listed feed, a 1.4 million limit, the three instructions that run
 * `require_listed`: `user_open_campaign` (paid), `user_open_with_credit` and `house_open_campaign`; the fix round of the whole-family reviews
 * added the last two): devnet binary, 216 openings (18 feeds), greatest 91,350 (paid, USDC, gold, the 18th), credit 87,447, house 80,824, least
 * 23,743; mainnet binary (hash 488b651f...), 384 openings (64 feeds; kind 8 never opens there), greatest 237,041 (paid, USDC, the 62nd), credit
 * 230,269, house 229,091, gold (the 64th) about 227,000 to 229,000, least 24,954. A run differs from the next by whole PDA bump tries (1,500 each,
 * a random address: the first run's greatest was 228,875), so the margin is 62,959 units, 21%, about 42 extra tries: 300,000 in all, a half above
 * the 200,000 default that a mainnet opening on one of the last fifth or so of the feeds exceeds, and a fifth of the transaction's 1,400,000 maximum.
 *
 * AFTER Sprint 57's A3 (the lists as compile-time bytes and a binary search, programs/brot-markets/src/feeds/table.rs; LiteSVM, 2026-12-05, the same
 * 216 and 384 openings): devnet binary, greatest 40,882 (house, SOL, the 6th), paid 35,446, credit 35,336, house 40,882, least 16,880; mainnet binary
 * (hash dba5a872..., commit 8022c4e8), greatest 45,010 (credit, USDC, the 47th), paid 40,286, credit 45,010, house 37,259, least 16,605: an opening
 * no longer depends on its feed's place in the list, and the greatest is under a quarter of the 200,000 default. The limit stays 300,000: whether
 * it is lowered is Ronaldo's [FD 2026-12-04 asked for it; nothing in the sprint's brief moves the number].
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
