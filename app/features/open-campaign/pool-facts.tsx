/**
 * Purpose: what the creation box shows beside a pool-average campaign's target (Sprint 43 section 6), once the pool's
 *          slot accepted it: the price per token now, its average over the last ten minutes, the pool's liquidity in
 *          US$ (both sides, at the opening's SOL/USD price), and the distance the target must keep from both, read
 *          from the config's kind parameters. The program checks all of it again when the creator signs.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */
"use client";

import { formatUsdCents } from "@brot/sdk/read";

import { POOL_SLOT } from "./copy-pool";
import type { PoolRead } from "./pool-check";
import { perToken } from "./preview-input";

export function PoolFacts({ pool, distanceBps, below }: { pool: PoolRead; distanceBps: number | null; below: boolean }) {
  const liquidity = formatUsdCents(pool.liquidityMicroUsd / 10_000n);
  return (
    <ul className="m-0 list-none space-y-0.5 p-0 text-xs text-muted" data-testid="pool-facts">
      <li>{POOL_SLOT.now(perToken(pool.spot, pool.unit))}</li>
      <li>{POOL_SLOT.recent(perToken(pool.recent, pool.unit))}</li>
      <li>{POOL_SLOT.liquidity(liquidity)}</li>
      {distanceBps === null ? null : <li>{POOL_SLOT.distance(distanceBps / 100, below)}</li>}
    </ul>
  );
}
