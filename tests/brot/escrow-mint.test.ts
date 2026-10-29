/**
 * Purpose: Sprint 29b's review round on the binary, the escrow and the mint (V5-PROGRAM-SPEC 1.0.7 section 5.13): the
 *          mint in the escrow's seeds, so a campaign id and a voucher nonce reused after a change of mint each take a
 *          new escrow while the old one, unreleased, still pays its recipient in the old mint; an escrow slot of
 *          another mint refused; a USDC voucher of another mint named (`VoucherMintMismatch`); and the SOL sweep
 *          leaving the escrows' rent floor, so an escrow move right after a sweep still finds its rent.
 * Version: 0.0.1
 * Sprint:  29b (the review round)
 */
import { describe, expect, test } from "bun:test";
import { type Address } from "@solana/kit";

import { ESCROW_RENT_FLOOR } from "@brot/sdk/read";
import {
  buildJoinWithVoucher,
  buildSetUsdc,
  buildSweepFees,
  buildVoucherLoad,
  buildVoucherReclaim,
} from "@brot/sdk/tx";

import { escrowPda, escrowReleaseIx, lamportsOf } from "./escrow-kit";
import { BTC_PRICE, readCampaign, readConfig } from "./flows";
import { setBtc } from "./invariant-harness";
import { resolveNo } from "./free-openings";
import * as P from "./program";
import { expectError, expectOk, now, send, setTime } from "./setup";
import { ataOf, createMint, setTokenAccount, setTokenState, tokenBalance } from "./usdc-kit";
import * as U from "./usdc-support";
import { tallyAndFinalize, validityIx } from "./vouchers";

/** A USDC campaign at `id` that NO won, `w.baker` its NO winner with `w.baker`'s ATA frozen, settled into its escrow. */
async function escrowedWin(w: U.UsdcWorld, id: bigint) {
  setBtc(w, BTC_PRICE, now(w.client) - 5n);
  const opened = await U.openUsdc(w, w.creator, undefined, id);
  expectOk(opened.sent);
  const { campaign } = opened;
  const loser = await U.usdcBaker(w);
  expectOk(await U.joinUsdc(w, w.baker, campaign, P.Side.No, 300n * U.USD));
  expectOk(await U.joinUsdc(w, loser, campaign, P.Side.Yes, 200n * U.USD));
  await resolveNo(w, campaign);
  await tallyAndFinalize(w, campaign, [w.baker.address, loser.address]);
  setTokenState(w, await ataOf(w.baker.address, w.mint), 2);
  expectOk(await send(w, [await U.settleEntryIx(w, campaign, w.baker.address, undefined, true)]));
  setTokenState(w, await ataOf(w.baker.address, w.mint), 1);
  expectOk(await send(w, [await U.settleEntryIx(w, campaign, loser.address)]));
  expectOk(await send(w, [await U.shareIx(w, campaign, w.creator.address)]));
  for (const ix of [await U.collectIx(w, campaign), await U.prizeIx(w, campaign, w.creator.address)])
    expectOk(await send(w, [ix]));
  expectOk(await send(w, [await U.closeIx(w, campaign, readCampaign(w, campaign).rent_payer as Address)]));
  return campaign;
}

/** The world with `mint` as its mint, the creator and the baker funded in it. */
async function inMint(w: U.UsdcWorld, mint: Address): Promise<U.UsdcWorld> {
  expectOk(await send(w, [await buildSetUsdc({ admin: w.admin, mint })]));
  const v = { ...w, mint, usdc: { mint } };
  for (const who of [w.creator, w.baker, w.voucherAuthority]) await U.fundUsdc(v, who.address, 100_000n * U.USD);
  return v;
}

describe("the escrow keeps its mint, and the fee vault keeps the escrows' rent", () => {
  test("a campaign id reused after a change of mint takes a new escrow; the old one still pays in its mint", async () => {
    const w = await U.usdcWorld();
    const id = 777_001n;
    const campaign = await escrowedWin(w, id);
    const old = await escrowPda(campaign, w.baker.address, w.mint);
    const held = tokenBalance(w, old);
    expect(held > 0n).toBe(true);
    const v = await inMint(w, await createMint(w.client));
    expect(await escrowedWin(v, id)).toBe(campaign);
    const fresh = await escrowPda(campaign, w.baker.address, v.mint);
    const freshHeld = tokenBalance(v, fresh);
    expect([fresh !== old, freshHeld > 0n, tokenBalance(w, old)]).toEqual([true, true, held]);
    // The old escrow named with the new mint is not that mint's escrow (PdaMismatch).
    const crossed = await escrowReleaseIx(campaign, w.baker.address, v.mint, { escrow: old });
    expectError(await send(v, [crossed]), "PdaMismatch");
    // Each pays its own recipient in its own mint, once.
    for (const [world, escrow, amount] of [[w, old, held] as const, [v, fresh, freshHeld] as const]) {
      const ata = await ataOf(w.baker.address, world.mint);
      const before = tokenBalance(world, ata);
      expectOk(await send(world, [await U.releaseIx(world, campaign, w.baker.address)]));
      expect([tokenBalance(world, ata) - before, world.client.svm.getAccount(escrow).exists]).toEqual([amount, false]);
    }
  });

  test("a voucher nonce reused after a change of mint takes a new escrow; a voucher of another mint is named", async () => {
    const w = await U.usdcWorld();
    expectOk(await send(w, [await validityIx(w.admin, 86_400)]));
    const loader = w.voucherAuthority;
    await U.fundUsdc(w, loader.address, 50n * U.USD);
    const reclaimFrozen = async (world: U.UsdcWorld) => {
      const load = { loader, baker: w.baker.address, lamports: 5n * U.USD, nonce: 0n, usdc: world.usdc };
      expectOk(await send(world, [await buildVoucherLoad(load)]));
      setTime(world.client, now(world.client) + 2n * 86_400n);
      const voucher = await P.voucherPda(w.baker.address, 0n);
      setTokenState(world, await ataOf(loader.address, world.mint), 2);
      const usdc = { ...world.usdc, toFeeVault: false, escrow: true };
      expectOk(await send(world, [await buildVoucherReclaim({ voucher, loader: loader.address, usdc })]));
      setTokenState(world, await ataOf(loader.address, world.mint), 1);
      return voucher;
    };
    const voucher = await reclaimFrozen(w);
    const old = await escrowPda(voucher, loader.address, w.mint);
    const v = await inMint(w, await createMint(w.client));
    expect(await reclaimFrozen(v)).toBe(voucher);
    expect([tokenBalance(w, old), tokenBalance(v, await escrowPda(voucher, loader.address, v.mint))]).toEqual([
      5n * U.USD,
      5n * U.USD,
    ]);
    // A USDC voucher loaded in the new mint, spent on a campaign of the old one: named, nothing moved.
    const load = { loader, baker: w.baker.address, lamports: 5n * U.USD, nonce: 1n, usdc: v.usdc };
    expectOk(await send(v, [await buildVoucherLoad(load)]));
    expectOk(await send(w, [await buildSetUsdc({ admin: w.admin, mint: w.mint })]));
    setBtc(w, BTC_PRICE, now(w.client) - 5n);
    const other = await U.openUsdc(w);
    expectOk(other.sent);
    const spend = await buildJoinWithVoucher({
      ...{ baker: w.baker, campaign: other.campaign, metricAccount: P.BTC_USD_ACCOUNT, nonce: 1n },
      ...{ loader: loader.address, side: P.Side.Yes, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0 },
      usdc: w.usdc,
    });
    // The tail names the campaign's mint (the old one); the voucher's token account holds the new one.
    expectError(await send(w, [spend]), "VoucherMintMismatch");
  });

  test("the SOL sweep leaves the escrows' rent floor: an escrow move right after a sweep still finds its rent", async () => {
    const w = await U.usdcWorld();
    const feeVault = await P.feeVaultPda();
    const recipient = (await readConfig(w)).fee_recipient as Address;
    expectOk(await send(w, [await buildSweepFees({ feeRecipient: recipient })]));
    const minimum = w.client.svm.minimumBalanceForRentExemption(0n);
    expect(lamportsOf(w, feeVault)).toBe(minimum + ESCROW_RENT_FLOOR);
    expectError(await send(w, [await buildSweepFees({ feeRecipient: recipient })]), "NothingToSweep");
    const campaign = await escrowedWin(w, 777_003n);
    expect(tokenBalance(w, await escrowPda(campaign, w.baker.address, w.mint)) > 0n).toBe(true);
    expect(lamportsOf(w, feeVault)).toBe(minimum + ESCROW_RENT_FLOOR - 2_039_280n);
    setTokenAccount(w.client, await ataOf(w.baker.address, w.mint), w.mint, w.baker.address, 0n);
    expectOk(await send(w, [await U.releaseIx(w, campaign, w.baker.address)]));
    expect(lamportsOf(w, feeVault)).toBe(minimum + ESCROW_RENT_FLOOR);
  });
});
