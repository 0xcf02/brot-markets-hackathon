/**
 * Purpose: the tiers the creation box prices from (Sprint 24: an opening pays its tier's exact price, never another
 *          amount): the spec's default prices until the config is read, and the tier an amount typed in US$ names.
 * Version: 0.0.1 (moved out of ./draft.ts, unchanged, when Sprint 37b added the currency and the co-creator)
 * Sprint:  24; 34; 37b
 */
import { Tier } from "@brot/sdk/read";

/** V5-PROGRAM-SPEC section 3.2's tier prices, whole US$, in slot order: the Loaf, the Batch, the Bakery. */
export const DEFAULT_TIER_PRICES: readonly bigint[] = [500n, 2_500n, 10_000n];

/**
 * The tier whose exact price the amount typed is (Sprint 24: an opening pays its tier's price, never another amount);
 * `null` for any other amount. `prices` are the config's offered tiers, in slot order.
 */
export function tierOfUsd(text: string, prices: readonly bigint[]): Tier | null {
  if (!/^\d{1,9}$/.test(text.trim())) return null;
  const slot = prices.indexOf(BigInt(text.trim()));
  return slot < 0 ? null : ((slot + 1) as Tier);
}
