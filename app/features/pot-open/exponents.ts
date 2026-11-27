/**
 * Purpose: the live exponent of a price feed's sponsored account, read in the browser (a price target or bound is stored at
 *          the exponent the feed holds; Sprint 50), for one feed and, since Sprint 52, for each price of a "which gets there
 *          first" question (a target is stored at its own feed's). A feed that cannot be read is left out, and the draft then
 *          lacks "price" instead of guessing a scale.
 * Version: 0.1.0 (split from ./use-pot-open.ts)
 * Sprint:  50 (lane qw); 52
 */
import { feedsOf, fetchRaw, readPriceUpdate, sponsoredPriceAddress } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";

/** The live price account's exponent for `symbol` (what a bound is stored at), or `null` while it cannot be read. */
export async function exponentOf(symbol: string | undefined): Promise<number | null> {
  const entry = feedsOf("devnet").find(([, s]) => s === symbol);
  if (!entry) return null;
  try {
    const live = await fetchRaw(rpc, (await sponsoredPriceAddress(entry[0])) as never);
    return live ? readPriceUpdate(live.owner, live.data, entry[0]).exponent : null;
  } catch {
    return null;
  }
}

/** Each price's live exponent, by ticker; a price that cannot be read is left out. */
export async function exponentsOf(symbols: readonly string[]): Promise<Record<string, number>> {
  const read = await Promise.all(symbols.map(async (s) => [s, await exponentOf(s)] as const));
  return Object.fromEntries(read.filter((r): r is readonly [string, number] => r[1] !== null));
}
