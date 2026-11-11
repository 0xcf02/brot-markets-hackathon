/**
 * Purpose: Sprint 29b's review round on the binary, the escrow's edges (V5-PROGRAM-SPEC 1.0.7 section 5.13): the
 *          recipient's signed release to a token account of its own, so an ATA given away strands nothing, with its
 *          refusals (another owner's account, another mint, a frozen account, no signature); a frozen escrow refused
 *          on the way in and out (`EscrowFrozen`); an escrow address funded with SOL in advance; two escrows created in
 *          one call; and nothing after `escrow_release`'s own accounts.
 * Version: 0.0.1
 * Sprint:  29b (the review round)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, lamports, type Address } from "@solana/kit";

import { splitShare } from "@brot/sdk/read";
import { buildEscrowRelease } from "@brot/sdk/tx";

import { escrowPda, giveAway, lamportsOf, writeEscrow } from "./escrow-kit";
import { readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import * as P from "./program";
import { expectError, expectOk, fundedWallet, send } from "./setup";
import { ataOf, createMint, setTokenAccount, setTokenState, TOKEN_RENT, tokenBalance } from "./usdc-kit";
import * as U from "./usdc-support";
import { tallyAndFinalize } from "./vouchers";

describe("the escrow's edges", () => {
  test("a recipient whose ATA was given away signs its release to a token account of its own", async () => {
    const w = await U.usdcWorld();
    const source = await P.campaignPda(880_001n);
    const who = w.baker;
    const escrow = await writeEscrow(w.client, source, who.address, w.mint, 7n);
    const ata = await ataOf(who.address, w.mint);
    giveAway(w, ata, w.creator.address);
    const own = (await generateKeyPairSigner()).address;
    const signed = (to: Address) =>
      buildEscrowRelease({ source, recipient: who.address, mint: w.mint, signer: who, to });
    // Without the signature only the ATA takes it, and it is given away; another account is not the ATA.
    expectError(await send(w, [await U.releaseIx(w, source, who.address)]), "RecipientTokenUnusable");
    setTokenAccount(w.client, own, w.mint, who.address, 0n);
    const unsigned = await signed(own);
    const plain = {
      ...unsigned,
      accounts: unsigned.accounts!.map((m, i) => (i === 2 ? { address: m.address, role: AccountRole.READONLY } : m)),
    };
    expectError(await send(w, [plain]), "TokenAccountMismatch");
    // Signed: another owner's account, another mint's, a frozen one are refused.
    const theirs = (await generateKeyPairSigner()).address;
    setTokenAccount(w.client, theirs, w.mint, w.creator.address, 0n);
    expectError(await send(w, [await signed(theirs)]), "TokenAccountMismatch");
    const otherMint = (await generateKeyPairSigner()).address;
    setTokenAccount(w.client, otherMint, await createMint(w.client), who.address, 0n);
    expectError(await send(w, [await signed(otherMint)]), "TokenAccountMismatch");
    setTokenState(w, own, 2);
    expectError(await send(w, [await signed(own)]), "RecipientTokenUnusable");
    setTokenState(w, own, 1);
    expectOk(await send(w, [await signed(own)]));
    expect([tokenBalance(w, own), w.client.svm.getAccount(escrow).exists]).toEqual([7n, false]);
  });

  test("a frozen escrow takes nothing in and pays nothing out (EscrowFrozen); thawed, it does both", async () => {
    const w = await U.usdcWorld();
    const { campaign, sent } = await U.openUsdc(w);
    expectOk(sent);
    const loser = await U.usdcBaker(w);
    expectOk(await U.joinUsdc(w, w.baker, campaign, P.Side.No, 300n * U.USD));
    expectOk(await U.joinUsdc(w, loser, campaign, P.Side.Yes, 200n * U.USD));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address, loser.address]);
    const escrow = await writeEscrow(w.client, campaign, w.baker.address, w.mint, 1n);
    setTokenState(w, escrow, 2);
    setTokenState(w, await ataOf(w.baker.address, w.mint), 2);
    const settle = await U.settleEntryIx(w, campaign, w.baker.address, undefined, true);
    expectError(await send(w, [settle]), "EscrowFrozen");
    setTokenState(w, await ataOf(w.baker.address, w.mint), 1);
    expectError(await send(w, [await U.releaseIx(w, campaign, w.baker.address)]), "EscrowFrozen");
    setTokenState(w, escrow, 1);
    setTokenState(w, await ataOf(w.baker.address, w.mint), 2);
    expectOk(await send(w, [settle]));
    expect(tokenBalance(w, escrow) > 300n * U.USD).toBe(true);
  });

  test("an escrow address funded in advance, and two escrows created in one call", async () => {
    const w = await U.usdcWorld();
    const co = await fundedWallet(w, 1n);
    await U.fundUsdc(w, co.address, 0n);
    const { campaign, sent } = await U.openUsdc(w, w.creator, { signer: co, shareBps: 4_000 });
    expectOk(sent);
    const loser = await U.usdcBaker(w);
    expectOk(await U.joinUsdc(w, w.baker, campaign, P.Side.No, 300n * U.USD));
    expectOk(await U.joinUsdc(w, loser, campaign, P.Side.Yes, 200n * U.USD));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address, loser.address]);
    const feeVault = await P.feeVaultPda();
    // A stranger funds the creator's escrow address with SOL before its first payout: it is topped up, not refused.
    const mine = await escrowPda(campaign, w.creator.address, w.mint);
    w.client.svm.airdrop(mine, lamports(1_000_000n));
    const theirs = await escrowPda(campaign, co.address, w.mint);
    for (const who of [w.creator.address, co.address]) setTokenState(w, await ataOf(who, w.mint), 2);
    const sol = lamportsOf(w, feeVault);
    const both = { creator: true, coCreator: true };
    expectOk(await send(w, [await U.shareIx(w, campaign, w.creator.address, co.address, both)]));
    const parts = splitShare(readCampaign(w, campaign).creator_share as bigint, 4_000);
    expect([tokenBalance(w, mine), tokenBalance(w, theirs)]).toEqual([parts.creator, parts.coCreator]);
    expect(sol - lamportsOf(w, feeVault)).toBe(2n * TOKEN_RENT - 1_000_000n);
    // The release returns every lamport of each escrow to the fee vault, the stranger's too.
    for (const who of [w.creator.address, co.address]) setTokenState(w, await ataOf(who, w.mint), 1);
    for (const who of [w.creator.address, co.address]) expectOk(await send(w, [await U.releaseIx(w, campaign, who)]));
    expect(lamportsOf(w, feeVault)).toBe(sol + 1_000_000n);
  });

  test("escrow_release refuses an account after its own (TokenTailNotExpected)", async () => {
    const w = await U.usdcWorld();
    const source = await P.campaignPda(880_004n);
    await writeEscrow(w.client, source, w.baker.address, w.mint, 3n);
    const ix = await U.releaseIx(w, source, w.baker.address);
    const extra = { ...ix, accounts: [...ix.accounts!, { address: source, role: AccountRole.READONLY }] };
    expectError(await send(w, [extra]), "TokenTailNotExpected");
    expectOk(await send(w, [ix]));
  });
});
