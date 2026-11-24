/**
 * Purpose: the one stand-in of the keeper's Cake tests on LiteSVM (Sprint 47, lane qs): Pyth's posting. LiteSVM holds
 *          no receiver or Wormhole binary, so the price path (src/cake-price.ts's `recordPricesAt`) is replaced by one
 *          that writes each due subject's K8 proof at a new address (as anyone can post one, `postPrice`), `gap`
 *          seconds after the moment, then lands the keeper's own `cake_record` through the keeper's own steps. Every
 *          other part runs as on the cluster; tests/pyth-post.test.ts holds the real posting to a devnet poster's bytes.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { FEEDS } from "../../../../tests/brot/questions-cake-kit";
import { postPrice } from "../../../../tests/brot/questions-cake-flow";
import type { World } from "../../../../tests/brot/setup";
import { cakeRecordIx } from "../../src/cake-ix";
import { landSteps } from "../../src/cake-land";
import type { PriceResult, recordPricesAt } from "../../src/cake-price";
import { feedHex } from "../../src/cake-rules";

const E8 = 100_000_000n;
const FIXTURE: Record<string, string> = {
  [FEEDS.SOL.id]: "pyth-sol-usd-devnet",
  [FEEDS.ETH.id]: "pyth-eth-usd-devnet",
};

/** The stand-in, and each moment it was asked for with its subjects. */
export function standInRecorder(w: World, o: { gap?: bigint; prices?: Record<string, [bigint, bigint]> } = {}) {
  const asked: { at: bigint; subjects: number[] }[] = [];
  const recordPrices: typeof recordPricesAt = async (deps, cake, owner, at, due) => {
    asked.push({ at, subjects: due.map((d) => d.subject) });
    const result: PriceResult = { recorded: [], refused: [], unproven: [], failed: null, posted: new Map() };
    for (const d of due) {
      const fixture = FIXTURE[feedHex(d.feedId!)]!;
      const price = o.prices?.[fixture]?.[d.what] ?? 100n * E8;
      const account = await postPrice(w, fixture, { price, publishTime: at + (o.gap ?? 2n), prev: at - 1n });
      const ix = await cakeRecordIx(cake, owner, d.what, 2 ** d.subject, [account]);
      const landed = await landSteps(deps.landing, "cakeRecord", "test", [[ix]]);
      if (landed.ok === true) result.recorded.push(d.subject);
      else if (landed.ok === false)
        result.refused.push({ subject: d.subject, refusal: landed.refusal ?? landed.detail });
    }
    return result;
  };
  return { recordPrices, asked };
}
