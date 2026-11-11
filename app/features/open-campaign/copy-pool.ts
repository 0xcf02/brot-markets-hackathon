/**
 * Purpose: the creation box's words for a pool-average campaign (Sprint 43 section 6; D-m vocabulary; English per
 *          L-01): the target's label in the pool's quote, the facts shown beside it, and the help before a pool is
 *          read. The refusals are copy-refusals-pool.ts's; the kind's words in the lists are copy.ts's.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */

export const POOL_SLOT = {
  target: (quote: string) => `Target (the token's average price, in ${quote} per token)`,
  now: (price: string) => `Now: ${price} in this pool.`,
  recent: (price: string) => `Average of the last ten minutes: ${price}.`,
  liquidity: (usd: string) => `Liquidity: ${usd}, both sides counted.`,
  distance: (pct: number, below: boolean) =>
    `The target must be at least ${pct}% ${below ? "below" : "above"} both of these prices. YES needs the median of 11 averages over the window to be at or ${below ? "below" : "above"} it.`,
  window:
    "The averages are read over the window between entries closing and the deadline, which the program wants long enough: pick a deadline a day away or more.",
} as const;
