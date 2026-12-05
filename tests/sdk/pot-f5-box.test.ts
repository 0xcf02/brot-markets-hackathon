/**
 * Purpose: the creation box's F5 questions against the binary (Sprint 50, second pass): the box's own `askOf`, read against what
 *          its hook reads (the chain's clock, the feed's live exponent, the epoch pace; here from the fake RPC over LiteSVM),
 *          names question 71 (bounds typed in US dollars) and question 76 (bounds in milliseconds on the next epoch), and
 *          `preparePotOpening` prepares each, its summary trusted, and lands it. The box's bounds are the Cake's bounds.
 *          Needs the SBF build. Filter: `bun test tests/ -t "the creation box opens"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, signTransactionMessageWithSigners } from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { askOf, FIRST_DRAFT, type PotDraft } from "../../app/features/pot-open/question";
import * as P from "../brot/program";
import { clockAt, E0, firstSlot } from "../brot/questions-clock-kit";
import { potWorld } from "../brot/questions-pot-kit";
import { setMainnetEpochSchedule } from "../brot/readers";
import { now, type World } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { raw } from "./pot-open-both";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const land = async (w: World, done: { message: Parameters<typeof signTransactionMessageWithSigners>[0] }) =>
  w.client.svm.sendTransaction(await signTransactionMessageWithSigners(done.message));

describe("the creation box opens", () => {
  test("a range question on a price: bounds typed in US dollars become the Cake's bounds, and it lands", async () => {
    const w = await potWorld({ formats: 0b1111 });
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const live = raw(w, P.SOL_USD_ACCOUNT)!;
    const exponent = R.readPriceUpdate(
      live.owner,
      live.data,
      R.feedsOf("devnet").find(([, s]) => s === "Crypto.SOL/USD")![0],
    ).exponent;
    const draft: PotDraft = {
      ...FIRST_DRAFT,
      shape: "ranges",
      tickers: ["Crypto.SOL/USD"],
      days: "7",
      bounds: "60, 120, 240",
    };
    const chain = await R.readChainTime(client);
    const q = askOf(draft, { chain, exponent, pace: null });
    if (!("ask" in q)) throw new Error(`a gap: ${q.gap}`);
    const done = await T.preparePotOpening({ rpc: client, opener: w.creator, ask: q.ask, path: "paid" });
    if (!done.ok)
      throw new Error(JSON.stringify(done, (_, v) => (typeof v === "bigint" ? String(v) : v)).slice(0, 300));
    expect(done.summary.trusted).toBe(true);
    expect(isFailedTransaction(await land(w, done))).toBe(false);
    const cake = R.viewCake(raw(w, await R.potCakeAddress(done.check.pot as never))!);
    expect(cake.content.bounds.slice(0, 3)).toEqual([6_000_000_000n, 12_000_000_000n, 24_000_000_000n]);
    expect(cake.records[0]!.exponent).toBe(exponent);
  });

  test("a Clock question: the next epoch, whole milliseconds, a deadline an hour before the epoch after; it lands", async () => {
    const w = await potWorld({ formats: 0b1111, sources: 1 << 4 });
    setMainnetEpochSchedule(w.client);
    const t = now(w.client);
    clockAt(w, { slot: firstSlot(E0) + 100_000n, epoch: E0, unix: t, start: t - 40_000n });
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const chain = await R.readChainTime(client);
    const pace = await T.readPace(client);
    const draft: PotDraft = { ...FIRST_DRAFT, shape: "slot", bounds: "400, 600" };
    const q = askOf(draft, { chain, exponent: null, pace });
    if (!("ask" in q)) throw new Error(`a gap: ${q.gap}`);
    expect([q.ask.epochStart, q.ask.epochEnd]).toEqual([E0 + 1n, E0 + 2n]);
    const done = await T.preparePotOpening({ rpc: client, opener: w.creator, ask: q.ask, path: "paid" });
    if (!done.ok)
      throw new Error(JSON.stringify(done, (_, v) => (typeof v === "bigint" ? String(v) : v)).slice(0, 300));
    expect(done.summary.trusted).toBe(true);
    expect(isFailedTransaction(await land(w, done))).toBe(false);
    const cake = R.viewCake(raw(w, await R.potCakeAddress(done.check.pot as never))!);
    expect([cake.content.bounds.slice(0, 2), cake.answerCount]).toEqual([[400n, 600n], 3]);
  });
});
