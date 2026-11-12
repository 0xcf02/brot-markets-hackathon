/**
 * Purpose: a pool-average campaign's page data once its pool is read (Sprint 43): its prices print per token in the
 *          pool's quote, through the shared value formatting (format.ts), from the page's `poolAsset` ("TICKER/QUOTE")
 *          and the campaign's `priceExponent` set to the token's decimals less the quote's, for display only (the
 *          program stores 0 there for this kind, and every act reads the campaign again from the chain). Pure.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */
import { poolAssetOf, poolShift, type PoolUnit } from "../campaigns/pool-unit";
import type { PageData } from "./load";

export const withPoolUnit = (data: PageData, unit: PoolUnit, ticker: string | null): PageData => ({
  ...data,
  campaign: { ...data.campaign, priceExponent: poolShift(unit) },
  poolAsset: poolAssetOf(ticker, unit),
});
