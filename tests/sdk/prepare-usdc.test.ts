/**
 * Purpose: A-3 in USDC end to end against the program's state (LiteSVM behind a local RPC; Sprint 29's open item 5,
 *          Sprint 37b): a USDC opening at its tier's exact units with no price read and the token vault's rent in the
 *          debit, then a USDC join with its Turbo, the units apart from the lamports, the retry's entry total; the
 *          payer's USDC account read before anything is built; the USDC switch off refused at the check.
 *          Filter: `bun test tests/ -t "A-3 in USDC"`.
 * Version: 0.0.1
 * Sprint:  37b (the SDK in USDC, switched off)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, signTransactionMessageWithSigners } from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";

import { ACCOUNT_LEN, Currency, ReaderKind, Side, TOKEN_ACCOUNT_LEN } from "@brot/sdk/read";
import { prepareJoin, prepareOpenCampaign } from "@brot/sdk/tx";

import { BTC_PRICE, readCampaign } from "../brot/flows";
import { QUESTION_LEN } from "../brot/opening";
import * as P from "../brot/program";
import { fundedWallet, now, rentFor } from "../brot/setup";
import { USD, usdcBaker, usdcOf, usdcWorld, vaultUnits, type UsdcWorld } from "../brot/usdc-support";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { ready } from "./prepared";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const choice = (w: UsdcWorld, over: object = {}) => ({
  kind: ReaderKind.PriceTouch,
  feedId: P.BTC_USD_FEED_ID,
  target: (BTC_PRICE * 11n) / 10n + BigInt(Math.floor(Math.random() * 1e6)),
  deadlineAt: now(w.client) + 7n * P.DAY,
  tier: P.Tier.Loaf,
  currency: Currency.Usdc,
  ...over,
});

async function opened(w: UsdcWorld) {
  const prepared = ready(
    await prepareOpenCampaign({ rpc: createSolanaRpc(rpc!.url), creator: w.creator, choice: choice(w) }),
  );
  const signed = await signTransactionMessageWithSigners(prepared.message);
  expect(isFailedTransaction(w.client.svm.sendTransaction(signed))).toBe(false);
  return prepared;
}

describe("A-3 in USDC", () => {
  test("an opening: the tier's exact units signed, no margin, the units apart, the token vault's rent counted", async () => {
    const w = await usdcWorld();
    rpc = startFakeRpc(w);
    const before = await usdcOf(w, w.creator.address);
    const prepared = await opened(w);
    expect(prepared.check.currency).toBe(Currency.Usdc);
    expect(prepared.maxLamports).toBe(500n * USD);
    expect(prepared.summary.unitsAtMost).toBe(500n * USD);
    expect(prepared.summary.lamportsAtMost).toBe(0n);
    const rents =
      rentFor(w, ACCOUNT_LEN.campaign) +
      rentFor(w, ACCOUNT_LEN.vault) +
      rentFor(w, QUESTION_LEN) +
      rentFor(w, TOKEN_ACCOUNT_LEN);
    expect(prepared.debit).toMatchObject({ payment: 0n, maxPayment: 0n, total: rents + 5_000n });
    expect(prepared.debit.usdc).toMatchObject({ mint: w.mint, units: 500n * USD, maxUnits: 500n * USD });
    expect(prepared.summary.lines[1]).toContain(`Open USDC campaign #${prepared.id}`);
    expect(before - (await usdcOf(w, w.creator.address))).toBe(500n * USD);
    const campaign = await P.campaignPda(prepared.id);
    expect(readCampaign(w, campaign)).toMatchObject({ currency: Currency.Usdc, min_entry_lamports: USD });
  });

  test("a join: its mint from the token vault, the entry and Turbo in units, the lamports only rents and the fee", async () => {
    const w = await usdcWorld();
    rpc = startFakeRpc(w);
    const campaign = await P.campaignPda((await opened(w)).id);
    const baker = await usdcBaker(w);
    const joined = ready(
      await prepareJoin({
        rpc: createSolanaRpc(rpc.url),
        baker,
        campaign,
        side: Side.No,
        amount: 40n * USD,
        turbo: true,
      }),
    );
    const turbo = joined.check.turbo;
    expect(turbo).toBeGreaterThan(0n);
    expect(joined.summary.unitsAtMost).toBe(40n * USD + turbo);
    const rents = rentFor(w, ACCOUNT_LEN.join) + rentFor(w, ACCOUNT_LEN.entry);
    expect(joined.debit).toMatchObject({ amount: 0n, turbo: 0n, rents, total: rents + 5_000n });
    expect(joined.debit.usdc).toEqual({ mint: w.mint, amount: 40n * USD, turbo, units: 40n * USD + turbo });
    expect(joined.summary.lines[1]).toContain("on NO with 40 USDC");
    const signed = await signTransactionMessageWithSigners(joined.message);
    expect(isFailedTransaction(w.client.svm.sendTransaction(signed))).toBe(false);
    expect(await vaultUnits(w, campaign)).toBe(540n * USD + turbo);
    // The retry guard: the saved total no longer matches once the first join landed.
    const retry = await prepareJoin({
      ...{ rpc: createSolanaRpc(rpc.url), baker, campaign, side: Side.No, amount: 40n * USD },
      expectedEntryTotal: joined.expectedEntryTotal,
    });
    expect(retry.ok).toBe(false);
    expect(retry.ok === false && retry.stage === "check" && retry.check.refusal.errorName).toBe("EntryTotalMismatch");
  });

  test("a baker with no USDC account, or too little, stops before anything is built", async () => {
    const w = await usdcWorld();
    rpc = startFakeRpc(w);
    const campaign = await P.campaignPda((await opened(w)).id);
    const none = await fundedWallet(w, 1n);
    const a = { rpc: createSolanaRpc(rpc.url), campaign, side: Side.Yes };
    const empty = await prepareJoin({ ...a, baker: none, amount: 5n * USD });
    expect(empty.ok === false && empty.stage === "funds" && empty.funds.problem).toBe("NoTokenAccount");
    const poor = await usdcBaker(w, 3n * USD);
    const short = await prepareJoin({ ...a, baker: poor, amount: 5n * USD });
    expect(short.ok === false && short.stage === "funds" && short.funds).toMatchObject({
      problem: "NotEnoughUnits",
      need: 5n * USD,
      have: 3n * USD,
    });
  });

  test("with the USDC switch off, a USDC opening stops at the check, as the program refuses it", async () => {
    const w = await usdcWorld(63);
    rpc = startFakeRpc(w);
    const prepared = await prepareOpenCampaign({
      rpc: createSolanaRpc(rpc.url),
      creator: w.creator,
      choice: choice(w),
    });
    expect(prepared.ok === false && prepared.stage === "check" && prepared.check.refusal.errorName).toBe(
      "FeatureDisabled",
    );
  });
});
