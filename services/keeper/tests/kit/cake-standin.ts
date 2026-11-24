/**
 * Purpose: the one stand-in of the keeper's Cake tests on LiteSVM (Sprint 47, lane qs): Pyth's posting. LiteSVM holds
 *          no receiver or Wormhole binary, so the proofs' posting (src/cake-price.ts's `postProofs`) is replaced by one
 *          that writes each missing feed's K8 proof at a new address (as anyone can post one, `postPrice`), `gap`
 *          seconds after the moment, and keeps it in the store; a dry run posts nothing. Every other part, the keeper's
 *          own `cake_record` included, runs as on the cluster; tests/pyth-post.test.ts holds the real posting to a
 *          devnet poster's bytes. `hold` makes it wait (a hanging service) until the test releases it.
 * Version: 0.2.0 (the fix round: the moment's posting, the hold)
 * Sprint:  47 (lane qs)
 */
import { FEEDS } from "../../../../tests/brot/questions-cake-kit";
import { postPrice } from "../../../../tests/brot/questions-cake-flow";
import type { World } from "../../../../tests/brot/setup";
import { proofKey, type postProofs } from "../../src/cake-price";

const E8 = 100_000_000n;
const FIXTURE: Record<string, string> = {
  [FEEDS.SOL.id]: "pyth-sol-usd-devnet",
  [FEEDS.ETH.id]: "pyth-eth-usd-devnet",
};

/** The stand-in, each moment it was asked for with its feeds, and the release of a hold. */
export function standInPoster(
  w: World,
  o: { gap?: bigint; prices?: Record<string, [bigint, bigint]>; what?: (at: bigint) => 0 | 1; hold?: boolean } = {},
) {
  const asked: { at: bigint; feeds: string[] }[] = [];
  let release: () => void = () => {};
  const held = o.hold ? new Promise<void>((done) => (release = done)) : Promise.resolve();
  const post: typeof postProofs = async (deps, store, at, feeds) => {
    asked.push({ at, feeds: [...feeds] });
    await held;
    if (deps.landing.dryRun) return { unproven: [], failed: null, wouldSend: true };
    for (const feed of feeds) {
      if (store.proofs.has(proofKey(feed, at))) continue;
      const fixture = FIXTURE[feed]!;
      const what = o.what?.(at) ?? 0;
      const price = o.prices?.[fixture]?.[what] ?? 100n * E8;
      store.proofs.set(
        proofKey(feed, at),
        await postPrice(w, fixture, { price, publishTime: at + (o.gap ?? 2n), prev: at - 1n }),
      );
    }
    return { unproven: [], failed: null, wouldSend: false };
  };
  return { post, asked, release: () => release() };
}
