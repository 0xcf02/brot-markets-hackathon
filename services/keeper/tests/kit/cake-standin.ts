/**
 * Purpose: the one stand-in of the keeper's Cake tests on LiteSVM (Sprint 47, lane qs): Pyth's posting. LiteSVM holds
 *          no receiver or Wormhole binary, so the proofs' posting (src/cake-price.ts's `postProofs`) is replaced by one
 *          that writes each missing feed's K8 proof at a new address (as anyone can post one, `postPrice`), `gap`
 *          seconds after the moment, and keeps it in the store; a dry run posts nothing. Every other part, the keeper's
 *          own `cake_record` included, runs as on the cluster; tests/pyth-post.test.ts holds the real posting to a
 *          devnet poster's bytes. `hold` makes it wait (a hanging service) until the test releases it. `own` writes
 *          the keeper as each posted account's write authority, as its own `post_update` does, so stage 1 finds its
 *          proofs among the keeper's posted accounts (Sprint 48).
 * Version: 0.3.0 (Sprint 48: `own`; 0.2.0, the fix round: the moment's posting, the hold)
 * Sprint:  47 (lane qs); 48
 */
import { getAddressEncoder, type Address } from "@solana/kit";

import { FEEDS } from "../../../../tests/brot/questions-cake-kit";
import { postPrice } from "../../../../tests/brot/questions-cake-flow";
import type { World } from "../../../../tests/brot/setup";
import { proofKey, type postProofs } from "../../src/cake-price";

const E8 = 100_000_000n;
const FIXTURE: Record<string, string> = {
  [FEEDS.BTC.id]: "pyth-btc-usd-devnet",
  [FEEDS.SOL.id]: "pyth-sol-usd-devnet",
  [FEEDS.ETH.id]: "pyth-eth-usd-devnet",
};

/** The posted account at `at` with `writer` as its write authority (PriceUpdateV2: bytes 8 to 40). */
function ownedBy(w: World, at: Address, writer: Address) {
  const account = w.client.svm.getAccount(at);
  if (!account.exists) throw new Error(`no posted account at ${at}`);
  const data = new Uint8Array(account.data);
  data.set(getAddressEncoder().encode(writer), 8);
  w.client.svm.setAccount({ ...account, address: at, data, space: BigInt(data.length) } as never);
}

/** The stand-in, each moment it was asked for with its feeds, and the release of a hold. */
export function standInPoster(
  w: World,
  o: {
    gap?: bigint;
    prices?: Record<string, [bigint, bigint]>;
    what?: (at: bigint) => 0 | 1;
    /** Sprint 51: a price by feed fixture and moment (a race's touch minutes), before `prices` and `what`. */
    priceAt?: (fixture: string, at: bigint) => bigint;
    hold?: boolean;
    own?: boolean;
  } = {},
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
      const price = o.priceAt?.(fixture, at) ?? o.prices?.[fixture]?.[what] ?? 100n * E8;
      const posted = await postPrice(w, fixture, { price, publishTime: at + (o.gap ?? 2n), prev: at - 1n });
      if (o.own) ownedBy(w, posted, deps.landing.payer.address);
      store.proofs.set(proofKey(feed, at), posted);
    }
    return { unproven: [], failed: null, wouldSend: false };
  };
  return { post, asked, release: () => release() };
}
