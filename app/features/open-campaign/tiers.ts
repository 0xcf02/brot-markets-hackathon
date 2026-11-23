/**
 * Purpose: the tiers the creation box prices from (Sprint 24: an opening pays its tier's exact price, never another
 *          amount): the spec's default prices until the config is read, and the tier an amount typed in US$ names.
 * Version: 0.1.0 (2026-11-23: `onOfferedTier`, for a config whose prices are not the defaults; 0.0.1, moved out of
 *          ./draft.ts, unchanged, when Sprint 37b added the currency and the co-creator)
 * Sprint:  24; 34; 37b; outside the roadmap (2026-11-23)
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

/**
 * The amount a draft holds once the config's tiers are read: its own while it names an offered tier, the first tier's
 * price otherwise. The prices are the admin's to change (devnet's are 5, 25 and 100 since 2026-11-23), so the box's
 * starting "500", or a price picked before a change, may name no tier.
 */
export function offeredUsd(text: string, prices: readonly bigint[]): string {
  return prices.length === 0 || tierOfUsd(text, prices) !== null ? text : prices[0]!.toString();
}

/** The draft on a tier the config offers (`offeredUsd`); a move drops the Levain credit picked for the old amount. */
export function onOfferedTier<D extends { usd: string; credit: boolean }>(
  draft: D,
  table: { count: number; tiers: readonly { priceUsd: bigint }[] } | null | undefined,
): D {
  const prices = table ? table.tiers.slice(0, table.count).map((t) => t.priceUsd) : [];
  const usd = offeredUsd(draft.usd, prices);
  return usd === draft.usd ? draft : { ...draft, usd, credit: false };
}
