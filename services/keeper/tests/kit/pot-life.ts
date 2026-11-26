/**
 * Purpose: a pot's life under the keeper on LiteSVM (Sprint 50, lane qs), shared by the keeper's and the indexer's pot
 *          tests: question 63's shape in SOL or USDC (BTC rises 10%, SOL 5%, ETH falls: answer 0 wins), three bakers (A
 *          on answer 0, B on 1, C on 2), the keeper's harness (kit/pot-keeper.ts) on it, the runs to its review, and the
 *          runs from the review window's end to the pot's close.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { expect } from "bun:test";
import { Status } from "@brot/sdk/read";

import { later, minuteOf } from "../../../../tests/brot/questions-cake-flow";
import { potJoinIx } from "../../../../tests/brot/questions-pot-flow";
import { ask, openPot, potWorld, readPot } from "../../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../../tests/brot/questions-pot-settle-kit";
import { balance, expectOk, fundedWallet, send, setTime } from "../../../../tests/brot/setup";
import { ataOf, tokenBalance } from "../../../../tests/brot/usdc-kit";
import { USD, usdcBaker, type UsdcWorld } from "../../../../tests/brot/usdc-support";
import { potKeeperOn } from "./pot-keeper";

const E8 = 100_000_000n;
// BTC rises 10%, SOL 5%, ETH falls: answer 0 (BTC, the first subject) wins.
export const PRICES = {
  "pyth-btc-usd-devnet": [60_000n * E8, 66_000n * E8],
  "pyth-sol-usd-devnet": [100n * E8, 105n * E8],
  "pyth-eth-usd-devnet": [3_000n * E8, 2_900n * E8],
} as never;

/** An open pot with three bakers entered (A on answer 0, B on 1, C on 2), and the keeper's harness on it. */
export async function opened(
  usdc: boolean,
  o: { bakers?: boolean; settle?: boolean; own?: boolean; small?: boolean; ask?: Parameters<typeof ask>[1] } = {},
) {
  const w = await potWorld();
  // The harness first: its RPC records every transaction the world lands from here on, the opening's and the joins'.
  let opens = 0n;
  const k = await potKeeperOn(w, {
    ...{ prices: PRICES, what: (t: bigint) => (t === opens ? 0 : 1) },
    ...(o.settle === undefined ? {} : { settle: o.settle }),
    ...(o.own ? { own: true } : {}),
  });
  const unit = usdc ? 10n * USD : 1_000_000_000n;
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const people = [await baker(), await baker(), await baker()];
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], usdc);
  const at = await openPot(w, ask(w, { usdc, ...o.ask }));
  expectOk(at.sent);
  if (o.bakers !== false)
    for (const [i, amount] of [2n, 1n, 1n].entries())
      expectOk(
        await send(w, [
          await potJoinIx(
            w,
            people[i]!,
            at,
            i,
            amount * (o.small ? (readPot(w, at.pot).min_entry_lamports as bigint) : unit),
          ),
        ]),
      );
  opens = minuteOf(readPot(w, at.pot).opens_at as bigint);
  return { w, at, k, people, wallets, before, usdc, accounts: [at.pot, at.vault, at.cake, at.question] };
}
export type Life = Awaited<ReturnType<typeof opened>>;

/** The keeper's runs to the pot's review: baselines, measures, `cake_resolve`. */
export async function toReview(l: Life) {
  const { w, at, k } = l;
  later(w, 10n);
  expect((await k.cycle()).report.recorded).toBe(3);
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  expect((await k.cycle()).report.recorded).toBe(3);
  expect((await k.cycle()).report.resolved).toBe(1);
  expect(readPot(w, at.pot).status).toBe(Status.InReview);
}

/** Runs until the pot is gone (at most `max` runs), the review window over first; the sums of what each run sent. */
export async function toTheClose(l: Life, max = 8) {
  const { w, at, k } = l;
  setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
  const sent = { landed: 0, runs: 0 };
  while (!gone(w, at.pot) && sent.runs < max) {
    const { pots } = await k.cycle();
    sent.landed += pots?.landed ?? 0;
    sent.runs++;
  }
  return sent;
}

export const holds = async (l: Life, wallet: string) =>
  l.usdc ? tokenBalance(l.w, await ataOf(wallet as never, (l.w as UsdcWorld).mint)) : balance(l.w, wallet as never);
