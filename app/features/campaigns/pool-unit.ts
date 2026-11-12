/**
 * Purpose: a pool-average campaign's price as every page writes it (Sprint 43): the program stores it as Q32.32 quote
 *          atoms per token atom, the format of the pool's own price record, so a page needs the pool's quote (SOL or
 *          USDC) and the two mints' decimals to print it per token: 4 significant digits below 1, 2 decimals from 1 up
 *          (what the creation box lets a creator type, open-campaign/pool-target.ts). Display only. Pure.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */

/** What a pool's price is written in: its quote, and the two mints' decimals. */
export type PoolUnit = { quote: "SOL" | "USDC"; quoteDecimals: number; baseDecimals: number };

const Q32 = 32n;

/** A stored Q32.32 price as the quote per token: 4 significant digits below 1, 2 decimals from 1 up. Display only. */
export function poolPriceText(stored: bigint, unit: PoolUnit): string {
  const shift = 18;
  const scaled = (stored * 10n ** BigInt(unit.baseDecimals + shift)) / ((10n ** BigInt(unit.quoteDecimals)) << Q32);
  const value = Number(scaled) / 10 ** shift;
  const small = value !== 0 && value < 1;
  return new Intl.NumberFormat("en-US", small ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 2 }).format(
    value,
  );
}

/** "0.00045 SOL": the price with its quote; the sentence adds "per token". */
export const poolPriceWithUnit = (stored: bigint, unit: PoolUnit) => `${poolPriceText(stored, unit)} ${unit.quote}`;

/**
 * Where a page holds a pool-average campaign's unit once its pool is read (curve-names.tsx): the card's or the page's
 * `asset` as "TICKER/QUOTE" and its `priceExponent` as the token's decimals less the quote's, so the shared value
 * formatting (campaign-page/format.ts) prints its prices per token.
 */
export const poolAssetOf = (ticker: string | null, unit: PoolUnit) => `${ticker ?? "Token"}/${unit.quote}`;
export const poolShift = (unit: PoolUnit) => unit.baseDecimals - unit.quoteDecimals;

/** The unit back from a page's asset and shift (the decimals' difference is all a price needs); `null` without. */
export function poolUnitOfAsset(shift: number, asset: string | null): PoolUnit | null {
  const quote = asset?.split("/").at(-1);
  if (quote !== "SOL" && quote !== "USDC") return null;
  return shift >= 0 ? { quote, quoteDecimals: 0, baseDecimals: shift } : { quote, quoteDecimals: -shift, baseDecimals: 0 };
}

/** A stored price from that asset and shift: "0.0005 SOL"; without them, the raw Q32.32 number, marked as such. */
export function poolValueText(value: bigint, shift: number, asset: string | null): string {
  const unit = poolUnitOfAsset(shift, asset);
  if (!unit) return `${value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")} (Q32.32)`;
  return poolPriceWithUnit(value, unit);
}
