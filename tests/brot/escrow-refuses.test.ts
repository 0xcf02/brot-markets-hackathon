/**
 * Purpose: the escrow's refusals on the binary (Sprint 29b, V5-PROGRAM-SPEC 1.0.6 section 5.13), each with its own
 *          error and moving nothing: a payout's escrow slots (needed for a frozen ATA, never one too many, the System
 *          Program first, the fee vault's PDA, the recipient's own escrow) and the fee vault's
 *          SOL for the rent; and `escrow_release` (its token program, the fee vault, the escrow's PDA and account, its
 *          mint, the recipient's ATA and whether that ATA can take it). The host's are in
 *          programs/brot-markets/tests/escrow_rules.rs; the slot matrix covers each slot's flags and types.
 * Version: 0.0.1
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, lamports, type Address, type Instruction } from "@solana/kit";

import { escrowPda, escrowReleaseIx, giveAway, lamportsOf, writeEscrow } from "./escrow-kit";
import { resolveNo } from "./free-openings";
import * as P from "./program";
import { expectError, expectOk, send } from "./setup";
import {
  ataOf,
  closeTokenAccount,
  createMint,
  setTokenAccount,
  setTokenState,
  tokenBalance,
  TOKEN_2022,
} from "./usdc-kit";
import * as U from "./usdc-support";
import { tallyAndFinalize } from "./vouchers";

/** `ix` with account `index` swapped for `address`. */
const swapped = (ix: Instruction, index: number, address: Address): Instruction => ({
  ...ix,
  accounts: ix.accounts!.map((a, i) => (i === index ? { ...a, address } : a)),
});

/** A USDC campaign NO won: the world's baker 300 on NO, another 200 on YES; finalized. */
async function decided(w: U.UsdcWorld) {
  const { campaign } = await U.openUsdc(w);
  const [a, b] = [w.baker, await U.usdcBaker(w)];
  expectOk(await U.joinUsdc(w, a, campaign, P.Side.No, 300n * U.USD));
  expectOk(await U.joinUsdc(w, b, campaign, P.Side.Yes, 200n * U.USD));
  await resolveNo(w, campaign);
  await tallyAndFinalize(w, campaign, [a.address, b.address]);
  return { campaign, a, b };
}

describe("the escrow refuses what it must, each with its own error, moving nothing", () => {
  test("a payout's escrow slots: needed for a frozen ATA, never extra, in order, and the fee vault's SOL for the rent", async () => {
    const w = await U.usdcWorld();
    const { campaign, a, b } = await decided(w);
    setTokenState(w, await ataOf(a.address, w.mint), 2);
    const vault = await U.vaultUnits(w, campaign);
    const full = await U.settleEntryIx(w, campaign, a.address, undefined, true);
    const listed = full.accounts!.length - 3;
    // No slots, or the System Program and the fee vault without the escrow: the escrow is required.
    expectError(await send(w, [await U.settleEntryIx(w, campaign, a.address)]), "EscrowRequired");
    expectError(await send(w, [{ ...full, accounts: full.accounts!.slice(0, -1) }]), "EscrowRequired");
    // Slots no recipient needs: on a usable ATA, or one escrow too many.
    expectError(
      await send(w, [await U.settleEntryIx(w, campaign, b.address, undefined, true)]),
      "TokenTailNotExpected",
    );
    const more = {
      ...full,
      accounts: [...full.accounts!, { address: P.SYSTEM_PROGRAM_ID, role: AccountRole.WRITABLE }],
    };
    expectError(await send(w, [more]), "TokenTailNotExpected");
    // The System Program first, then the program's fee vault, then this recipient's own escrow of this campaign.
    expectError(await send(w, [swapped(full, listed, TOKEN_2022)]), "WrongSystemProgram");
    expectError(await send(w, [swapped(full, listed + 1, b.address)]), "WrongOwner");
    expectError(await send(w, [swapped(full, listed + 1, campaign)]), "PdaMismatch");
    expectError(
      await send(w, [swapped(full, listed + 2, await escrowPda(campaign, b.address, w.mint))]),
      "PdaMismatch",
    );
    // The recipient's escrow of another mint is not this payout's (Sprint 29b's review: the mint in the seeds).
    const other = await escrowPda(campaign, a.address, await createMint(w.client));
    expectError(await send(w, [swapped(full, listed + 2, other)]), "PdaMismatch");
    // The fee vault advances the rent from its SOL above its own minimum only.
    const feeVault = await P.feeVaultPda();
    const account = w.client.svm.getAccount(feeVault);
    if (!account.exists) throw new Error("no fee vault");
    const minimum = w.client.svm.minimumBalanceForRentExemption(0n);
    w.client.svm.setAccount({ ...account, address: feeVault, lamports: lamports(minimum + 2_039_279n) });
    expectError(await send(w, [full]), "EscrowRentUnavailable");
    expect(await U.vaultUnits(w, campaign)).toBe(vault);
    w.client.svm.setAccount({ ...account, address: feeVault, lamports: lamports(minimum + 2_039_280n) });
    expectOk(await send(w, [full]));
    expect(lamportsOf(w, feeVault)).toBe(minimum);
  });

  test("escrow_release refuses, in its order: the token program, the fee vault, the escrow, its mint, the recipient's ATA", async () => {
    const w = await U.usdcWorld();
    const [source, who] = [await P.campaignPda(9_001n), w.baker.address];
    const ata = await ataOf(who, w.mint);
    const release = (over: Parameters<typeof escrowReleaseIx>[3] = {}, mint = w.mint) =>
      escrowReleaseIx(source, who, mint, over);
    // No escrow yet: the PDA is right, but it holds no token account.
    expectError(await send(w, [await release()]), "TokenAccountMismatch");
    const escrow = await writeEscrow(w.client, source, who, w.mint, 7n);
    expectError(await send(w, [await release({ tokenProgram: TOKEN_2022 })]), "TokenAccountMismatch");
    expectError(await send(w, [await release({ feeVault: await P.configPda() })]), "PdaMismatch");
    expectError(
      await send(w, [await escrowReleaseIx(await P.campaignPda(9_002n), who, w.mint, { escrow })]),
      "PdaMismatch",
    );
    const other = await createMint(w.client);
    expectError(await send(w, [await release({ token: ata }, other)]), "TokenAccountMismatch");
    expectError(
      await send(w, [await release({ token: await ataOf(w.creator.address, w.mint) })]),
      "TokenAccountMismatch",
    );
    // The recipient's ATA frozen, given away or closed cannot take it: called again once it can.
    setTokenState(w, ata, 2);
    expectError(await send(w, [await release()]), "RecipientTokenUnusable");
    setTokenState(w, ata, 1);
    giveAway(w, ata, w.creator.address);
    expectError(await send(w, [await release()]), "RecipientTokenUnusable");
    closeTokenAccount(w, ata);
    expectError(await send(w, [await release()]), "RecipientTokenUnusable");
    expect(tokenBalance(w, escrow)).toBe(7n);
    setTokenAccount(w.client, ata, w.mint, who, 0n);
    expectOk(await send(w, [await release()]));
    expect([tokenBalance(w, ata), w.client.svm.getAccount(escrow).exists]).toEqual([7n, false]);
    expectError(await send(w, [await release()]), "TokenAccountMismatch");
  });
});
