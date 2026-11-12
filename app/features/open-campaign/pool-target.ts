/**
 * Purpose: a pool-average campaign's target (Sprint 43 section 6), typed per token in the pool's quote (SOL or USDC)
 *          and stored as the program compares it: Q32.32 quote atoms per token atom, the format of the pool's own price
 *          record. Parsed as text into bigints, never through a float; rounded away from the price (up for "at or
 *          above", down for "at or below"), so the campaign never asks for less than the sentence says. At most 4
 *          significant digits below 1 and 2 decimals from 1 up, and a stored value of at least 100,000 (2^32 is about
 *          4.3 billion), so the stored target always prints back as the very number typed. Pure.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */

import type { PoolUnit } from "../campaigns/pool-unit";

export type { PoolUnit } from "../campaigns/pool-unit";

/** The smallest stored target: below it, the rounding to Q32.32 could move the fourth significant digit. */
export const POOL_TARGET_MIN = 100_000n;
const Q32 = 32n;

/** "0.00045", "1.25", "1,250.5": digits, a dot, commas only grouping thousands; `null` for anything else. */
function decimalOf(text: string): { digits: bigint; fraction: number } | null {
  const match = /^(\d{1,30}|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,30}))?$/.exec(text.trim());
  if (!match) return null;
  const fraction = match[2] ?? "";
  return { digits: BigInt(match[1].replace(/,/g, "") + fraction), fraction: fraction.length };
}

/** At most 4 significant digits below 1, at most 2 decimals from 1 up (what the sentence prints). */
export function poolPrecisionOk(text: string): boolean {
  const [whole, fraction = ""] = text.trim().replace(/,/g, "").split(".");
  if (BigInt(whole || "0") > 0n) return fraction.length <= 2;
  return fraction.replace(/^0+/, "").length <= 4;
}

/** The typed price per token as the program stores it, rounded away from the price; `null` when it can't be. */
export function poolTargetOf(text: string, unit: PoolUnit, direction: "above" | "below"): bigint | null {
  const parsed = decimalOf(text);
  if (!parsed || parsed.digits === 0n || !poolPrecisionOk(text)) return null;
  const num = (parsed.digits * 10n ** BigInt(unit.quoteDecimals)) << Q32;
  const den = 10n ** BigInt(parsed.fraction + unit.baseDecimals);
  const stored = direction === "above" ? (num + den - 1n) / den : num / den;
  return stored >= POOL_TARGET_MIN ? stored : null;
}
