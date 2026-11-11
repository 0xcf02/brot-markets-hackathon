/**
 * Purpose: a change of the USDC mint strands nothing, on the binary (Sprint 29b, V5-PROGRAM-SPEC 1.0.6 section 5.13,
 *          [FD 2026-10-29]): the admin sets a second mint, which creates that mint's fee vault token account; a
 *          campaign and a voucher opened under the first keep it (a tail naming the other mint is refused), settle,
 *          close and are reclaimed in it, Brot's fee lands in the first mint's fee vault token account and is swept
 *          from it; a new opening takes the second mint.
 * Version: 0.0.1
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint)
 */
import { describe, expect, test } from "bun:test";
import { getAddressDecoder, type Address } from "@solana/kit";

import { buildSetUsdc, buildSweepFees, buildVoucherLoad, buildVoucherReclaim } from "@brot/sdk/tx";

import { readCampaign, readConfig } from "./flows";
import { resolveNo } from "./free-openings";
import * as P from "./program";
import { expectError, expectOk, now, send, setTime } from "./setup";
import { ataOf, createMint, feeVaultTokenPda, setTokenAccount, tokenBalance, vaultTokenPda } from "./usdc-kit";
import * as U from "./usdc-support";
import { tallyAndFinalize, validityIx } from "./vouchers";

/** The mint a token account holds (bytes 0..32). */
const mintOf = (w: U.UsdcWorld, at: Address) =>
  getAddressDecoder().decode(new Uint8Array((w.client.svm.getAccount(at) as { data: Uint8Array }).data).slice(0, 32));

describe("a change of the USDC mint strands nothing", () => {
  test("a campaign and a voucher keep their mint; Brot's fee is swept in it; a new opening takes the new mint", async () => {
    const w = await U.usdcWorld();
    const first = w.mint;
    const { campaign } = await U.openUsdc(w);
    expectOk(await U.joinUsdc(w, w.baker, campaign, P.Side.No, 300n * U.USD));
    await U.fundUsdc(w, w.voucherAuthority.address, 5n * U.USD);
    const load = { loader: w.voucherAuthority, baker: w.baker.address, lamports: 5n * U.USD, nonce: 0n };
    expectOk(await send(w, [await buildVoucherLoad({ ...load, usdc: w.usdc })]));

    const second = await createMint(w.client);
    expectOk(await send(w, [await buildSetUsdc({ admin: w.admin, mint: second })]));
    expect((await readConfig(w)).usdc_mint).toBe(second);
    for (const mint of [first, second]) expect(mintOf(w, await feeVaultTokenPda(mint))).toBe(mint);
    const w2 = { ...w, mint: second, usdc: { mint: second } };
    await U.fundUsdc(w2, w.creator.address, 1_000n * U.USD);
    const opened = await U.openUsdc(w2);
    expectOk(opened.sent);
    expect(mintOf(w, await vaultTokenPda(opened.campaign))).toBe(second);

    // The first campaign keeps its mint: a tail naming the second is refused, its own is taken.
    const other = await U.usdcBaker(w);
    expectError(await U.joinUsdc(w2, other, campaign, P.Side.Yes, 200n * U.USD), "TokenAccountMismatch");
    expectOk(await U.joinUsdc(w, other, campaign, P.Side.Yes, 200n * U.USD));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address, other.address]);
    for (const baker of [w.baker, other]) expectOk(await send(w, [await U.settleEntryIx(w, campaign, baker.address)]));
    expectOk(await send(w, [await U.shareIx(w, campaign, w.creator.address)]));
    expectError(await send(w, [await U.collectIx(w2, campaign)]), "TokenAccountMismatch");
    expectOk(await send(w, [await U.collectIx(w, campaign)]));
    expectOk(await send(w, [await U.prizeIx(w, campaign, w.creator.address)]));
    expectOk(await send(w, [await U.closeIx(w, campaign, readCampaign(w, campaign).rent_payer as Address)]));
    const firstFees = tokenBalance(w, await feeVaultTokenPda(first));
    expect(firstFees > 0n).toBe(true);

    // The voucher loaded under the first mint comes back in it.
    expectOk(await send(w, [await validityIx(w.admin, 86_400)]));
    setTime(w.client, now(w.client) + 61n * 86_400n);
    const voucher = await P.voucherPda(w.baker.address, 0n);
    const reclaim = { voucher, loader: w.voucherAuthority.address, usdc: { mint: first, toFeeVault: false } };
    expectOk(await send(w, [await buildVoucherReclaim(reclaim)]));
    expect(tokenBalance(w, await ataOf(w.voucherAuthority.address, first))).toBe(5n * U.USD);

    // The sweep takes the first mint's fees after the change, to the fee recipient's ATA in that mint.
    const feeRecipient = (await readConfig(w)).fee_recipient as Address;
    setTokenAccount(w.client, await ataOf(feeRecipient, first), first, feeRecipient, 0n);
    const swept = expectOk(await send(w, [await buildSweepFees({ feeRecipient, usdc: { mint: first } })]));
    expect(swept.events.find((e) => e.name === "TokenFeesSwept")?.data).toMatchObject({
      mint: first,
      amount: firstFees,
    });
    expect(tokenBalance(w, await feeVaultTokenPda(first))).toBe(0n);
  });
});
