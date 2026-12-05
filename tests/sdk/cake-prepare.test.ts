/**
 * Purpose: kind 19 through the SDK's A-3 (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.2 and 8.2; FD 2026-11-24, the
 *          compact content): `prepareCakeOpening` builds `cake_create` and the opening in one transaction, its summary
 *          trusted and its bound the opening's, its simulation passing, its size within 1,232 bytes, and it lands in
 *          LiteSVM with the Cake attached and the marker at the SDK's own key; a question refused by `cake_create`
 *          stops at the check with the program's error; and `prepareJoin` on the campaign, the baker passed to the
 *          house demonstration's check. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 through the SDK"`.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, signTransactionMessageWithSigners } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { CAKE_LANDING_MARGIN_SECS, CAKE_TRY_AGAIN, prepareCakeOpening, prepareJoin } from "@brot/sdk/tx";

import * as P from "../brot/program";
import { cakeWorld } from "../brot/questions-cake-kit";
import { now, setPriceAccount, setTime } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { ready } from "./prepared";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const onGrid = (t: bigint) => t - (t % 300n);
const duel = (deadlineAt: bigint, feeds: [number, number] = [3, 1]): R.CakeQuestion => ({
  format: R.Format.Duel,
  subjects: [
    { source: R.SubjectSource.PythPrice, group: 0, feedIndex: feeds[0] },
    { source: R.SubjectSource.PythPrice, group: 1, feedIndex: feeds[1] },
  ],
  deadlineAt,
});

describe("kind 19 through the SDK", () => {
  test("SOL against ETH: one transaction, said, simulated, within 1,232 bytes, landed; then a join", async () => {
    const w = await cakeWorld();
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const prepared = await prepareCakeOpening({
      rpc: client,
      creator: w.creator,
      question: duel(onGrid(now(w.client) + 7n * P.DAY)),
      tier: P.Tier.Loaf,
    });
    const done = ready(prepared);
    expect(done.summary.trusted).toBe(true);
    expect(done.summary.items.map((i) => i.name)).toContain("CakeCreate");
    expect(done.summary.lines.join(" ")).toContain("that this transaction opens next");
    expect(done.transaction.messageBytes.length + 1 + 64).toBeLessThanOrEqual(1_232);
    w.client.svm.sendTransaction(await signTransactionMessageWithSigners(done.message));
    const campaign = await P.campaignPda(done.id);
    const raw = (at: string) => {
      const a = w.client.svm.getAccount(at as never);
      return a.exists ? { address: at, owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
    };
    const c = R.decodeCampaign(raw(campaign)!);
    const cake = R.viewCake(raw(c.metricAccount)!);
    expect([c.kind, cake.owner]).toEqual([19, campaign]);
    expect(c.question as string).toBe(done.check.ok ? (done.check.question as string) : "");
    const join = await prepareJoin({ rpc: client, baker: w.creator, campaign, side: R.Side.No, amount: P.SOL });
    expect(ready(join).summary.trusted).toBe(true);
  });

  test("within 60 s of the next 300 s boundary it is not prepared, in SOL or in USDC: try again in a minute", async () => {
    const w = await cakeWorld();
    rpc = startFakeRpc(w);
    const boundary = onGrid(now(w.client)) + 300n;
    setTime(w.client, boundary - 20n);
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: boundary - 25n });
    for (const currency of [R.Currency.Sol, R.Currency.Usdc]) {
      const prepared = await prepareCakeOpening({
        rpc: createSolanaRpc(rpc.url),
        creator: w.creator,
        question: { ...duel(boundary + 7n * P.DAY), currency },
        tier: P.Tier.Loaf,
      });
      expect([currency, prepared.stage, prepared.ok ? "" : "retry" in prepared ? prepared.retry : ""]).toEqual([
        currency,
        "timing",
        CAKE_TRY_AGAIN,
      ]);
    }
    expect(CAKE_LANDING_MARGIN_SECS).toBe(60n);
  });

  test("a feed Brot cannot record on devnet stops at the check, as cake_create refuses it", async () => {
    const w = await cakeWorld();
    rpc = startFakeRpc(w);
    const prepared = await prepareCakeOpening({
      rpc: createSolanaRpc(rpc.url),
      creator: w.creator,
      question: duel(onGrid(now(w.client) + 7n * P.DAY), [7, 6]),
      tier: P.Tier.Loaf,
    });
    expect(prepared.ok ? "ok" : prepared.stage === "check" ? prepared.check.refusal.errorName : prepared.stage).toBe(
      "FeedNotOnList",
    );
  });
});
