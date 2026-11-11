/**
 * Purpose: a USDC payout whose recipient's ATA cannot take it, on the binary (V5-PROGRAM-SPEC section 5.13): a closed
 *          ATA holds the payout back in the campaign's token vault (`PayoutReserved`, Sprint 29), nothing moved and no
 *          book changed, and the same instruction pays it, exactly once, when the ATA is opened again; any other
 *          account, the recipient's own or a stranger's, is refused, never held. A frozen ATA (Sprint 29b) moves the
 *          payout into the recipient's escrow in the same call, so the campaign closes, and `escrow_release` pays it
 *          once the ATA is thawed; the co-creator's part takes its own escrow.
 * Version: 0.0.3 (Sprint 29b: a frozen ATA takes the escrow; 0.0.2, Sprint 29's review: the recipient's ATA only)
 * Sprint:  29 (USDC and co-creators); 29b
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import { ReserveSource, splitShare } from "@brot/sdk/read";

import { readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import * as P from "./program";
import { expectError, expectOk, fundedWallet, send } from "./setup";
import { escrowPda } from "./escrow-kit";
import { ataOf, closeTokenAccount, setTokenAccount, setTokenState, tokenBalance } from "./usdc-kit";
import {
  closeIx,
  collectIx,
  fundUsdc,
  joinUsdc,
  openUsdc,
  prizeIx,
  releaseIx,
  settleEntryIx,
  shareIx,
  USD,
  usdcBaker,
  usdcOf,
  usdcWorld,
  vaultUnits,
  type UsdcWorld,
} from "./usdc-support";
import { tallyAndFinalize } from "./vouchers";

/** A USDC campaign NO won: `a` 300 on NO, `b` 200 on YES; finalized. */
async function decided(w: UsdcWorld, co?: { signer: Awaited<ReturnType<typeof fundedWallet>>; shareBps: number }) {
  const { campaign, sent } = await openUsdc(w, w.creator, co);
  expectOk(sent);
  const [a, b] = [w.baker, await usdcBaker(w)];
  expectOk(await joinUsdc(w, a, campaign, P.Side.No, 300n * USD));
  expectOk(await joinUsdc(w, b, campaign, P.Side.Yes, 200n * USD));
  await resolveNo(w, campaign);
  await tallyAndFinalize(w, campaign, [a.address, b.address]);
  return { campaign, a, b };
}

const reserved = (sent: Awaited<ReturnType<typeof send>>) =>
  sent.ok ? sent.events.find((e) => e.name === "PayoutReserved")?.data : undefined;

describe("a USDC payout to a token account that cannot take it is held back, never lost and never paid twice", () => {
  test("a frozen ATA moves the baker's payout into its escrow; the campaign closes; thawed, the release pays it once", async () => {
    const w = await usdcWorld();
    const { campaign, a, b } = await decided(w);
    const ata = await ataOf(a.address, w.mint);
    setTokenState(w, ata, 2);
    const vault = await vaultUnits(w, campaign);
    // Without its escrow slots the payout is refused, not held: a frozen wallet needs its escrow (Sprint 29b).
    expectError(await send(w, [await settleEntryIx(w, campaign, a.address)]), "EscrowRequired");
    const paid = expectOk(await send(w, [await settleEntryIx(w, campaign, a.address, undefined, true)]));
    const settled = paid.events.find((e) => e.name === "EntrySettled")?.data as { amount: bigint; turboAmount: bigint };
    const owed = settled.amount + settled.turboAmount;
    expect(owed > 300n * USD).toBe(true);
    const escrow = await escrowPda(campaign, a.address, w.mint);
    expect([tokenBalance(w, escrow), vault - (await vaultUnits(w, campaign))]).toEqual([owed, owed]);
    expect(w.client.svm.getAccount(await P.entryPda(campaign, a.address)).exists).toBe(false);
    expectError(await send(w, [await settleEntryIx(w, campaign, a.address, undefined, true)]), "AlreadySettled");
    expectOk(await send(w, [await settleEntryIx(w, campaign, b.address)]));
    expectOk(await send(w, [await shareIx(w, campaign, w.creator.address)]));
    expectOk(await send(w, [await prizeIx(w, campaign, w.creator.address)]));
    // Nothing waits on the frozen wallet: the fee and the close go on.
    expectOk(await send(w, [await collectIx(w, campaign)]));
    const rentPayer = readCampaign(w, campaign).rent_payer as Address;
    expectOk(await send(w, [await closeIx(w, campaign, rentPayer)]));
    // The release waits for the ATA, then pays it once and closes the escrow.
    expectError(await send(w, [await releaseIx(w, campaign, a.address)]), "RecipientTokenUnusable");
    setTokenState(w, ata, 1);
    const before = tokenBalance(w, ata);
    const released = expectOk(await send(w, [await releaseIx(w, campaign, a.address)]));
    expect(released.events.find((e) => e.name === "EscrowReleased")?.data).toMatchObject({
      ...{ escrow, source: campaign, recipient: a.address, tokenAccount: ata, mint: w.mint, amount: owed },
    });
    expect([tokenBalance(w, ata) - before, w.client.svm.getAccount(escrow).exists]).toEqual([owed, false]);
    expectError(await send(w, [await releaseIx(w, campaign, a.address)]), "TokenAccountMismatch");
  });

  test("a closed ATA holds it back; only the reopened ATA takes it: the baker's other account or a stranger's is refused", async () => {
    const w = await usdcWorld();
    const { campaign, a } = await decided(w);
    const ata = await ataOf(a.address, w.mint);
    closeTokenAccount(w, ata);
    expect(reserved(expectOk(await send(w, [await settleEntryIx(w, campaign, a.address)])))?.amount).toBeDefined();
    const stranger = await usdcBaker(w);
    const theirs = await ataOf(stranger.address, w.mint);
    expectError(await send(w, [await settleEntryIx(w, campaign, a.address, theirs)]), "TokenAccountMismatch");
    const own = (await generateKeyPairSigner()).address;
    setTokenAccount(w.client, own, w.mint, a.address, 0n);
    expectError(await send(w, [await settleEntryIx(w, campaign, a.address, own)]), "TokenAccountMismatch");
    setTokenAccount(w.client, ata, w.mint, a.address, 0n);
    expectOk(await send(w, [await settleEntryIx(w, campaign, a.address)]));
    expect([tokenBalance(w, own), tokenBalance(w, ata) > 300n * USD]).toEqual([0n, true]);
  });

  test("the co-creator's part has its own escrow: the creator is paid, the frozen co-creator's part escrowed, once (I13)", async () => {
    const w = await usdcWorld();
    const co = await fundedWallet(w, 1n);
    await fundUsdc(w, co.address, 0n);
    const coAta = await ataOf(co.address, w.mint);
    setTokenState(w, coAta, 2);
    const { campaign, a, b } = await decided(w, { signer: co, shareBps: 2_500 });
    const parts = splitShare(readCampaign(w, campaign).creator_share as bigint, 2_500);
    const creatorBefore = await usdcOf(w, w.creator.address);
    const share = (escrow?: { coCreator?: boolean; creator?: boolean }) =>
      shareIx(w, campaign, w.creator.address, co.address, escrow);
    expectError(await send(w, [await share()]), "EscrowRequired");
    // The slots follow the recipients that need one, in order: the creator's escrow sits where the co-creator's must.
    expectError(await send(w, [await share({ creator: true, coCreator: true })]), "PdaMismatch");
    const first = expectOk(await send(w, [await share({ coCreator: true })]));
    expect(first.events.find((e) => e.name === "CreatorShareSettled")?.data).toMatchObject({
      amount: parts.creator,
      coCreatorAmount: parts.coCreator,
    });
    expect((await usdcOf(w, w.creator.address)) - creatorBefore).toBe(parts.creator);
    const escrow = await escrowPda(campaign, co.address, w.mint);
    expect([tokenBalance(w, escrow), tokenBalance(w, coAta)]).toEqual([parts.coCreator, 0n]);
    expectError(await send(w, [await share()]), "AlreadySettled");
    for (const baker of [a, b]) expectOk(await send(w, [await settleEntryIx(w, campaign, baker.address)]));
    expectOk(await send(w, [await collectIx(w, campaign)]));
    expectOk(await send(w, [await prizeIx(w, campaign, w.creator.address)]));
    const rentPayer = readCampaign(w, campaign).rent_payer as Address;
    expectOk(await send(w, [await closeIx(w, campaign, rentPayer)]));
    setTokenState(w, coAta, 1);
    expectOk(await send(w, [await releaseIx(w, campaign, co.address)]));
    expect([tokenBalance(w, coAta), w.client.svm.getAccount(escrow).exists]).toEqual([parts.coCreator, false]);
  });

  test("a closed co-creator's ATA still holds its part back: PayoutReserved names it, and the reopened ATA takes it once", async () => {
    const w = await usdcWorld();
    const co = await fundedWallet(w, 1n);
    const { campaign } = await decided(w, { signer: co, shareBps: 2_500 });
    const parts = splitShare(readCampaign(w, campaign).creator_share as bigint, 2_500);
    const first = expectOk(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]));
    expect(first.events.find((e) => e.name === "CreatorShareSettled")?.data).toMatchObject({
      amount: parts.creator,
      coCreatorAmount: 0n,
    });
    const again = expectOk(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]));
    expect(reserved(again)).toMatchObject({ source: ReserveSource.CreatorShare, coCreatorAmount: parts.coCreator });
    await fundUsdc(w, co.address, 0n);
    expectOk(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]));
    expect(tokenBalance(w, await ataOf(co.address, w.mint))).toBe(parts.coCreator);
    expectError(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]), "AlreadySettled");
  });
});
