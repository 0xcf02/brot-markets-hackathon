/**
 * Purpose: the guards of the A-3 preparation (Sprint 05 review): a retried join that already landed is
 *          refused instead of doubled (A-9, M2); the slippage is bounded (L3); a transaction the cluster
 *          refuses in simulation is not ready (L8); an opening returns the program's first refusal in its
 *          order even when the price is stale (L2); the config's schedule section reaches the checks (L4, since
 *          Sprint 24 read from the config instead of a compiled drill schedule).
 *          Filter: `bun test tests/ -t "the preparation's guards"`.
 * Version: 0.1.1 (Sprint 24: the tier; the schedule from the config)
 * Sprint:  05 (SDK)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, signTransactionMessageWithSigners } from "@solana/kit";

import { ReaderKind, Side } from "@brot/sdk/read";
import { prepareJoin, prepareOpenCampaign, type OpeningChoice } from "@brot/sdk/tx";

import { BTC_PRICE, DEFAULT_SCHEDULE, openedCampaign } from "../brot/flows";
import * as I from "../brot/instructions";
import { openingWorld, STALE, type OpeningWorld } from "../brot/opening";
import * as P from "../brot/program";
import { expectOk, fundedWallet, now, send, setPriceAccount } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { ready } from "./prepared";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const btcAbove = (w: OpeningWorld, days: bigint): OpeningChoice => ({
  kind: ReaderKind.PriceTouch,
  feedId: P.BTC_USD_FEED_ID,
  target: (BTC_PRICE * 11n) / 10n,
  deadlineAt: now(w.client) + days * P.DAY,
  tier: P.Tier.Loaf,
});

describe("the preparation's guards", () => {
  test("a retry that passes the saved entry total is refused once the first join landed (A-9)", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    rpc = startFakeRpc(w);
    const join = { rpc: createSolanaRpc(rpc.url), baker: w.creator, campaign, side: Side.Yes, amount: P.SOL };
    const first = ready(await prepareJoin(join));
    const saved = first.expectedEntryTotal;
    w.client.svm.sendTransaction(await signTransactionMessageWithSigners(first.message));
    const retry = await prepareJoin({ ...join, expectedEntryTotal: saved });
    expect(retry.ok || retry.stage !== "check" ? null : retry.check.refusal.errorName).toBe("EntryTotalMismatch");
    // Without the saved total, a new preparation reads the landed one and would add a second entry.
    expect(ready(await prepareJoin(join)).expectedEntryTotal).toBe(P.SOL);
  });

  test("the slippage is an integer from 0 to 2,000 basis points", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    rpc = startFakeRpc(w);
    const join = { rpc: createSolanaRpc(rpc.url), baker: w.creator, campaign, side: Side.Yes, amount: P.SOL };
    for (const slippageBps of [-1, 0.5, 2_001, 10_000]) {
      await expect(prepareJoin({ ...join, slippageBps })).rejects.toThrow(RangeError);
    }
    expect(ready(await prepareJoin({ ...join, slippageBps: 2_000 })).minReturnBps).toBeGreaterThan(0);
  });

  test("a join the cluster refuses in simulation is not ready, though the SDK's checks passed", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    rpc = startFakeRpc(w);
    const poor = await fundedWallet(w, 1n);
    const prepared = await prepareJoin({
      rpc: createSolanaRpc(rpc.url),
      baker: poor,
      campaign,
      side: Side.Yes,
      amount: 2n * P.SOL,
    });
    expect(prepared.ok).toBe(false);
    if (prepared.ok || prepared.stage !== "simulation") throw new Error(`expected the simulation stage`);
    expect([prepared.simulation.ok, prepared.summary.trusted]).toEqual([false, true]);
  });

  test("an opening returns the program's first refusal in its order, even when SOL/USD is stale", async () => {
    const w = await openingWorld();
    rpc = startFakeRpc(w);
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: STALE });
    const open = () =>
      prepareOpenCampaign({ rpc: createSolanaRpc(rpc!.url), creator: w.creator, choice: btcAbove(w, 7n) });
    const stale = await open();
    expect(stale.ok || stale.stage !== "check" ? null : stale.check.refusal.errorName).toBe("SolUsdStale");
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    // The pause (row 8) comes before the payment (row 7) in the program: the stale price no longer speaks first.
    const paused = await open();
    expect(paused.ok || paused.stage !== "check" ? null : paused.check.refusal.errorName).toBe("OpenWhilePaused");
  });

  test("the config's schedule reaches the checks: the shortest campaign moves with the section", async () => {
    const w = await openingWorld();
    rpc = startFakeRpc(w);
    const prepare = (seconds: bigint) =>
      prepareOpenCampaign({
        rpc: createSolanaRpc(rpc!.url),
        creator: w.creator,
        choice: { ...btcAbove(w, 0n), deadlineAt: now(w.client) + seconds },
      });
    const refusal = (p: Awaited<ReturnType<typeof prepare>>) =>
      p.ok ? "ready" : p.stage === "check" ? p.check.refusal.errorName : p.stage;
    // Section 3.2's 15 minutes: one second less is refused before any simulation, an hour is ready.
    expect(refusal(await prepare(899n))).toBe("DurationTooShort");
    expect(refusal(await prepare(3_600n))).toBe("ready");
    // Two hours at least once the admin sets it: the SDK reads the section the opening will read.
    const longer = { ...DEFAULT_SCHEDULE, min_duration_secs: 7_200 };
    expectOk(await send(w, [await I.setScheduleIx(w.admin, longer)]));
    expect(refusal(await prepare(3_600n))).toBe("DurationTooShort");
  });
});
