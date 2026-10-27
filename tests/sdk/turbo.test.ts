/**
 * Purpose: the SDK's Turbo (V5-PROGRAM-SPEC 1.0.5 section 5.7; Sprint 28): `turboOf` refusing in the program's order;
 *          the live estimate of the Turbo's return from the pool totals (the spec's example, a one-sided pot, a loss
 *          with and without Turbo winners); the signed-bytes summary of a join and a voucher join with the Turbo (the
 *          surcharge at the campaign's rate when the screen read it, the bound, what can leave the wallet); and the
 *          A-3 preparation of a join with the Turbo, its exact surcharge signed and counted in the debit, then landed.
 *          Filter: `bun test tests/ -t "the SDK's Turbo"`.
 * Version: 0.0.1
 * Sprint:  28 (the Turbo pool)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, generateKeyPairSigner, signTransactionMessageWithSigners } from "@solana/kit";

import { BrotRefusal, decodeCampaign, Side, turboOf, turboReturnEstimate, turboSurcharge } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { openedCampaign, readCampaign } from "../brot/flows";
import { openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { accountData } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { ready } from "./prepared";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const refusal = (f: () => unknown) => {
  try {
    f();
    return "accepted";
  } catch (error) {
    return error instanceof BrotRefusal ? error.errorName : `threw ${error}`;
  }
};
const SOL = P.SOL;

describe("the SDK's Turbo", () => {
  test("turboOf: none at 0, then the switch, a zero surcharge and the bound, in the program's order", () => {
    expect(turboOf(0n, 19n, 500, 0)).toBe(0n);
    expect(refusal(() => turboOf(1n, 19n, 500, 63 & ~4))).toBe("FeatureDisabled");
    expect(refusal(() => turboOf(1n, 19n, 500, 63))).toBe("TurboTooSmall");
    expect(refusal(() => turboOf(49n, 1_000n, 500, 63))).toBe("TurboAboveMaxLamports");
    expect(turboOf(50n, 1_000n, 500, 63)).toBe(50n);
    expect(turboSurcharge(SOL, 500)).toBe(SOL / 20n);
  });

  test("the live estimate: the spec's example, a one-sided pot, and a loss with or without Turbo winners", () => {
    const pools = (yes: bigint, no: bigint) => ({
      poolYes: 0n,
      poolNo: 0n,
      turboYes: yes,
      turboNo: no,
      turboFeeBps: 2_000,
    });
    const withPots = (p: ReturnType<typeof pools>) => ({ ...p, poolYes: 100n * SOL, poolNo: 100n * SOL });
    // US$5 of Turbo on a US$100 entry, everyone with Turbo: the other entries already in, this one makes the side's.
    const cases: [bigint, bigint, bigint][] = [
      [75n, 20n, 6n],
      [45n, 50n, 9n],
      [15n, 80n, 21n],
    ];
    for (const [mine, theirs, back] of cases) {
      const estimate = turboReturnEstimate(withPots(pools(mine, theirs)), Side.Yes, 100n, 5n);
      expect(estimate.ifWins).toBe(back);
      expect(estimate.ifLoses).toBe(0n);
    }
    // One side empty: one-sided, every Turbo back whole either way.
    expect(turboReturnEstimate(pools(10n, 0n), Side.Yes, SOL, 5n)).toEqual({ ifWins: 5n, ifLoses: 5n });
    // No Turbo on the other side: a loss shares the losers' Turbo less Brot's 20%.
    expect(turboReturnEstimate(withPots(pools(95n, 0n)), Side.Yes, 100n, 5n)).toEqual({ ifWins: 5n, ifLoses: 4n });
    expect(turboReturnEstimate(withPots(pools(5n, 5n)), Side.No, 100n, 0n)).toEqual({ ifWins: 0n, ifLoses: 0n });
  });

  test("the summary names the Turbo and its bound, and counts it in what can leave the wallet", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    const stored = decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) });
    const [baker, loader] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
    const terms = { campaign, metricAccount: P.BTC_USD_ACCOUNT, side: Side.Yes, minReturnBps: 0, joinIndex: 0 };
    const joined = await T.buildJoinCampaign({
      ...{ baker, ...terms, amount: 2n * SOL, expectedEntryTotal: 0n, maxTurboLamports: SOL / 10n },
    });
    const spent = await T.buildJoinWithVoucher({
      ...{ baker, ...terms, nonce: 3n, loader: loader.address, expectedEntryTotal: 0n, maxTurboLamports: SOL / 20n },
    });
    const context = { campaigns: new Map([[campaign as string, stored]]) };
    const read = T.summarizeInstructions([joined, spent], { context });
    expect(read.trusted).toBe(true);
    expect(read.lamportsAtMost).toBe(2n * SOL + SOL / 10n + SOL / 20n);
    const [join, voucher] = read.items.map((item) => item.text);
    expect(join).toContain("a Turbo of 0.100000000 SOL on top from the baker's wallet (5.00% of the entry)");
    expect(join).toContain("refused above the signed bound of 0.100000000 SOL");
    expect(voucher).toContain("the Turbo on top from the baker's wallet, 5.00% of the entry");
    const blind = T.summarizeInstructions([joined]).items[0].text;
    expect(blind).toContain("the Turbo on top from the baker's wallet, at most 0.100000000 SOL");
    const none = await T.buildJoinCampaign({ baker, ...terms, amount: SOL, expectedEntryTotal: 0n });
    expect(T.summarizeInstructions([none]).items[0]).toMatchObject({ lamportsAtMost: SOL });
    expect(T.summarizeInstructions([none]).items[0].text).toContain("with no Turbo");
  });

  test("a join with the Turbo, prepared: the exact surcharge signed as the bound and counted in the debit", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    rpc = startFakeRpc(w);
    const amount = 3n * SOL;
    const prepared = ready(
      await T.prepareJoin({
        rpc: createSolanaRpc(rpc.url),
        baker: w.creator,
        campaign,
        side: Side.No,
        amount,
        turbo: true,
      }),
    );
    const turbo = amount / 20n;
    expect(prepared.check.turbo).toBe(turbo);
    expect(prepared.debit.turbo).toBe(turbo);
    expect(prepared.debit.total).toBe(amount + turbo + prepared.debit.rents + prepared.debit.networkFee);
    expect(prepared.summary.lamportsAtMost).toBeGreaterThanOrEqual(amount + turbo);
    expect(prepared.simulation.events[0]?.data).toMatchObject({ turboAmount: turbo });
    const signed = await signTransactionMessageWithSigners(prepared.message);
    expect(w.client.svm.sendTransaction(signed).toString()).not.toContain("err");
    expect(readCampaign(w, campaign)).toMatchObject({ pool_no: amount, turbo_no: turbo });
  });
});
