/**
 * Purpose: the escrow on the binary (Sprint 29b, V5-PROGRAM-SPEC 1.0.6 section 5.13): every payout path that Sprint 29
 *          held back moves a frozen or given-away recipient's part into an escrow of its own in the same call, the
 *          books count it as paid and the campaign or voucher closes; an escrow takes a second payout to the same
 *          wallet; `escrow_release` pays every unit it holds (units sent to it by hand too) to the recipient's own ATA
 *          once that ATA can take it, once, and its rent goes back to the fee vault, which advanced it.
 * Version: 0.0.1
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import {
  buildSettleSealedFee,
  buildSettleSponsorPrize,
  buildSponsorAddPrize,
  buildSponsorJoinCampaign,
  buildTallyLateJoins,
  buildVoucherLoad,
  buildVoucherReclaim,
} from "@brot/sdk/tx";

import { escrowPda, giveAway, lamportsOf } from "./escrow-kit";
import { readCampaign } from "./flows";
import * as P from "./program";
import { voidAsHouseFailure } from "./sealed-flows";
import { expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";
import { ataOf, closeTokenAccount, setTokenAccount, setTokenState, TOKEN_RENT, tokenBalance } from "./usdc-kit";
import * as U from "./usdc-support";
import { resolveVoid, validityIx } from "./vouchers";

const sumOf = (sent: Awaited<ReturnType<typeof send>>, name: string, field: string) =>
  sent.ok ? ((sent.events.find((e) => e.name === name)?.data as Record<string, bigint>)[field] ?? 0n) : -1n;

describe("a frozen or given-away recipient takes an escrow, and the campaign or voucher closes", () => {
  test("a void the house caused: the prize, an added prize, a sealed fee and its entry each into their wallet's escrow", async () => {
    const w = await U.usdcWorld();
    const { campaign } = await U.openUsdc(w);
    const sealer = await U.usdcBaker(w);
    const metricAccount = readCampaign(w, campaign).metric_account as Address;
    const sealed = { side: P.Side.No, entryUsd: 500n, maxLamports: 500n * U.USD, minReturnBps: 0 };
    const join = { expectedEntryTotal: 0n, expectedParamsVersion: 0, joinIndex: 0, usdc: w.usdc };
    const ix = await buildSponsorJoinCampaign({ sponsor: sealer, campaign, metricAccount, ...sealed, ...join });
    expectOk(await send(w, [ix]));
    const patron = await U.usdcBaker(w);
    const add = { usd: 600n, maxLamports: 600n * U.USD, expectedParamsVersion: 0, usdc: w.usdc };
    expectOk(await send(w, [await buildSponsorAddPrize({ sponsor: patron, campaign, ...add })]));
    await resolveVoid(w, campaign);
    // The joins tallied, then the team records the void as the house's failure inside the window: the snapshot with it.
    expectOk(await send(w, [await buildTallyLateJoins({ campaign, baker: sealer.address, from: 0, to: 1 })]));
    await voidAsHouseFailure(w, w.team, campaign);

    // The creator's ATA frozen, the patron's given away, the sealer's frozen.
    const [creatorAta, patronAta, sealerAta] = await Promise.all(
      [w.creator, patron, sealer].map((s) => ataOf(s.address, w.mint)),
    );
    const stranger = (await fundedWallet(w, 1n)).address;
    setTokenState(w, creatorAta, 2);
    giveAway(w, patronAta, stranger);
    setTokenState(w, sealerAta, 2);
    const feeVault = await P.feeVaultPda();
    const sol = lamportsOf(w, feeVault);

    expectError(await send(w, [await U.prizeIx(w, campaign, w.creator.address)]), "EscrowRequired");
    const prize = expectOk(await send(w, [await U.prizeIx(w, campaign, w.creator.address, true)]));
    const returned = sumOf(prize, "PrizeSettled", "prizeReturned") + sumOf(prize, "PrizeSettled", "openingFeeReturned");
    expect(tokenBalance(w, await escrowPda(campaign, w.creator.address, w.mint))).toBe(returned);
    const settlePrize = { campaign, sponsor: patron.address, usdc: w.usdc };
    expectError(await send(w, [await buildSettleSponsorPrize(settlePrize)]), "EscrowRequired");
    expectOk(await send(w, [await buildSettleSponsorPrize({ ...settlePrize, escrow: true })]));
    expect(tokenBalance(w, await escrowPda(campaign, patron.address, w.mint))).toBe(600n * U.USD);
    // The sealer's refunded fee and its refunded entry: one escrow, created by the first, topped up by the second.
    const fee = { campaign, sponsor: sealer.address, usdc: w.usdc, escrow: true };
    expectOk(await send(w, [await buildSettleSealedFee(fee)]));
    const sealerEscrow = await escrowPda(campaign, sealer.address, w.mint);
    expect(tokenBalance(w, sealerEscrow)).toBe(50n * U.USD);
    expectOk(await send(w, [await U.settleEntryIx(w, campaign, sealer.address, undefined, true)]));
    expect(tokenBalance(w, sealerEscrow)).toBe(500n * U.USD);
    // Three escrows, three rents advanced by the fee vault; nothing waits on the three wallets.
    expect(sol - lamportsOf(w, feeVault)).toBe(3n * TOKEN_RENT);
    expectOk(await send(w, [await U.collectIx(w, campaign)]));
    expectOk(await send(w, [await U.closeIx(w, campaign, readCampaign(w, campaign).rent_payer as Address)]));
    expect(await U.vaultUnits(w, campaign)).toBe(0n);

    // The releases: each once its ATA can take it, every unit (one sent by hand too), each rent back.
    setTokenState(w, creatorAta, 1);
    expectOk(await send(w, [await U.releaseIx(w, campaign, w.creator.address)]));
    expectError(await send(w, [await U.releaseIx(w, campaign, patron.address)]), "RecipientTokenUnusable");
    giveAway(w, patronAta, patron.address);
    const before = tokenBalance(w, patronAta);
    expectOk(await send(w, [await U.releaseIx(w, campaign, patron.address)]));
    expect(tokenBalance(w, patronAta) - before).toBe(600n * U.USD);
    setTokenAccount(w.client, sealerEscrow, w.mint, sealerEscrow, 500n * U.USD + 1n);
    setTokenState(w, sealerAta, 1);
    const sealerBefore = tokenBalance(w, sealerAta);
    const released = expectOk(await send(w, [await U.releaseIx(w, campaign, sealer.address)]));
    expect(sumOf(released, "EscrowReleased", "amount")).toBe(500n * U.USD + 1n);
    expect(tokenBalance(w, sealerAta) - sealerBefore).toBe(500n * U.USD + 1n);
    expect(lamportsOf(w, feeVault)).toBe(sol);
    for (const who of [w.creator, patron, sealer])
      expectError(await send(w, [await U.releaseIx(w, campaign, who.address)]), "TokenAccountMismatch");
  });

  test("a voucher's reclaim to a frozen loader: the units into the loader's escrow of the voucher, the voucher closed", async () => {
    const w = await U.usdcWorld();
    const authority = w.voucherAuthority;
    await U.fundUsdc(w, authority.address, 50n * U.USD);
    for (const nonce of [0n, 1n]) {
      const load = { loader: authority, baker: w.baker.address, lamports: 5n * U.USD, nonce, usdc: w.usdc };
      expectOk(await send(w, [await buildVoucherLoad(load)]));
    }
    expectOk(await send(w, [await validityIx(w.admin, 86_400)]));
    setTime(w.client, now(w.client) + 61n * 86_400n);
    const ata = await ataOf(authority.address, w.mint);
    const reclaim = async (nonce: bigint, escrow: boolean) =>
      buildVoucherReclaim({
        voucher: await P.voucherPda(w.baker.address, nonce),
        loader: authority.address,
        usdc: { ...w.usdc, toFeeVault: false, escrow },
      });
    setTokenState(w, ata, 2);
    expectError(await send(w, [await reclaim(0n, false)]), "EscrowRequired");
    expectOk(await send(w, [await reclaim(0n, true)]));
    const voucher = await P.voucherPda(w.baker.address, 0n);
    expect(w.client.svm.getAccount(voucher).exists).toBe(false);
    expect(tokenBalance(w, await escrowPda(voucher, authority.address, w.mint))).toBe(5n * U.USD);
    // A closed loader's ATA has no reserve path on a reclaim: it refuses, and the reopened ATA takes it.
    const held = tokenBalance(w, ata);
    closeTokenAccount(w, ata);
    expectError(await send(w, [await reclaim(1n, false)]), "RecipientTokenUnusable");
    setTokenAccount(w.client, ata, w.mint, authority.address, held, 1);
    expectOk(await send(w, [await reclaim(1n, false)]));
    expectOk(await send(w, [await U.releaseIx(w, voucher, authority.address)]));
    expect(tokenBalance(w, ata)).toBe(held + 10n * U.USD);
  });
});
