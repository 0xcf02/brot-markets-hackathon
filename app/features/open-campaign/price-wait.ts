/**
 * Purpose: the creation box's wait for Pyth's SOL/USD price, pure (2026-11-05): every opening in SOL, a Levain
 *          credit's included, reads that price, and the program refuses it once older than `max_price_age`
 *          (`SolUsdStale`). On devnet Pyth now posts it about every five minutes, so the box says how old it is, what
 *          the program takes, and that the page turns the button on by itself; the credit opening says its reason
 *          beside its own button (credit-open.tsx), in the same words as the notice above the sections.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-05: the demo's opening that waited on Pyth's price)
 */
import {
  publishedWithin,
  readPriceUpdate,
  type ChainTime,
  type FetchedAccount,
  type GlobalConfig,
} from "@brot/sdk/read";

import type { Issue } from "./check-issues";
import { SOL_USD_WAIT } from "./copy-refusals";

export type PriceWait = { ageSecs: bigint; maxAgeSecs: number };

/** What the box reads that the wait depends on. */
export type WaitWorld = {
  config: { params: Pick<GlobalConfig["params"], "maxPriceAge" | "solUsdFeedId"> } | null;
  solUsd: FetchedAccount | null;
  clock: Pick<ChainTime, "unixTimestamp">;
};

/** The SOL/USD price's age when the program would refuse it as stale; `null` while fresh, unread or unreadable. */
export function solUsdWait(world: WaitWorld | null): PriceWait | null {
  if (!world?.config || !world.solUsd) return null;
  try {
    const feedId = new Uint8Array(world.config.params.solUsdFeedId);
    const reading = readPriceUpdate(world.solUsd.owner, world.solUsd.data, feedId);
    const maxAgeSecs = world.config.params.maxPriceAge;
    if (publishedWithin(reading, world.clock.unixTimestamp, maxAgeSecs)) return null;
    const ageSecs = world.clock.unixTimestamp - reading.publishTime;
    // A price stamped ahead of the clock is stale too, but has no age to say: the generic words stay.
    return ageSecs > 0n ? { ageSecs, maxAgeSecs } : null;
  } catch {
    return null;
  }
}

/** Seconds in words: "45 s", "2 min", "3 min 40 s". */
export function ageText(secs: bigint | number): string {
  const total = BigInt(secs) < 0n ? 0n : BigInt(secs);
  const [min, s] = [total / 60n, total % 60n];
  if (min === 0n) return `${s} s`;
  return s === 0n ? `${min} min` : `${min} min ${s} s`;
}

/** An issue's words for the box, with the SOL/USD price's age when that is what it waits for. */
export function issueText(issue: Pick<Issue, "text" | "refusal">, wait: PriceWait | null): string {
  if (issue.refusal !== "SolUsdStale" || wait === null) return issue.text;
  return SOL_USD_WAIT(ageText(wait.ageSecs), ageText(wait.maxAgeSecs));
}
