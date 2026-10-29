/**
 * Purpose: the reserve path of a USDC payout on the binary (Sprint 29, V5-PROGRAM-SPEC section 5.13): a recipient's
 *          token account that is frozen, or its ATA closed, holds the payout back in the campaign's token vault
 *          (`PayoutReserved`), nothing moved and no book changed; the same instruction pays it, exactly once, when the
 *          ATA can take it; any other account, the recipient's own or a stranger's, is refused, never held; close
 *          waits for every payout; and the co-creator's part has a reserve of its own.
 * Version: 0.0.2 (Sprint 29's review: the recipient's ATA only)
 * Sprint:  29 (USDC and co-creators)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import { ReserveSource, splitShare } from "@brot/sdk/read";

import { readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import * as P from "./program";
import { expectError, expectOk, fundedWallet, send } from "./setup";
import { ataOf, closeTokenAccount, setTokenAccount, setTokenState, tokenBalance } from "./usdc-kit";
import {
  closeIx,
  collectIx,
  fundUsdc,
  joinUsdc,
  openUsdc,
  prizeIx,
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
  test("a frozen ATA holds the baker's payout; close waits; thawed, the same call pays it once", async () => {
    const w = await usdcWorld();
    const { campaign, a, b } = await decided(w);
    const ata = await ataOf(a.address, w.mint);
    setTokenState(w, ata, 2);
    const [vault, open] = [await vaultUnits(w, campaign), readCampaign(w, campaign).entries_open];
    const held = expectOk(await send(w, [await settleEntryIx(w, campaign, a.address)]));
    const event = reserved(held);
    expect(event).toMatchObject({ source: ReserveSource.Entry, recipient: a.address, tokenAccount: ata });
    expect(event!.amount > 300n * USD).toBe(true);
    expect([await vaultUnits(w, campaign), readCampaign(w, campaign).entries_open]).toEqual([vault, open]);
    expect(w.client.svm.getAccount(await P.entryPda(campaign, a.address)).exists).toBe(true);
    expectOk(await send(w, [await settleEntryIx(w, campaign, b.address)]));
    expectOk(await send(w, [await shareIx(w, campaign, w.creator.address)]));
    expectOk(await send(w, [await prizeIx(w, campaign, w.creator.address)]));
    // The fee and the close wait for the entry still owed (`CampaignNotSettled`).
    expectError(await send(w, [await collectIx(w, campaign)]), "CampaignNotSettled");
    const rentPayer = readCampaign(w, campaign).rent_payer as Address;
    expectError(await send(w, [await closeIx(w, campaign, rentPayer)]), "CampaignNotSettled");
    setTokenState(w, ata, 1);
    const before = tokenBalance(w, ata);
    expectOk(await send(w, [await settleEntryIx(w, campaign, a.address)]));
    expect(tokenBalance(w, ata) - before).toBe(event!.amount);
    expectError(await send(w, [await settleEntryIx(w, campaign, a.address)]), "AlreadySettled");
    expectOk(await send(w, [await collectIx(w, campaign)]));
    expectOk(await send(w, [await closeIx(w, campaign, rentPayer)]));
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

  test("the co-creator's part has its own reserve: the creator is paid, the frozen co-creator later, once (I13)", async () => {
    const w = await usdcWorld();
    const co = await fundedWallet(w, 1n);
    await fundUsdc(w, co.address, 0n);
    const coAta = await ataOf(co.address, w.mint);
    setTokenState(w, coAta, 2);
    const { campaign, a, b } = await decided(w, { signer: co, shareBps: 2_500 });
    const parts = splitShare(readCampaign(w, campaign).creator_share as bigint, 2_500);
    const creatorBefore = await usdcOf(w, w.creator.address);
    const first = expectOk(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]));
    expect(first.events.find((e) => e.name === "CreatorShareSettled")?.data).toMatchObject({
      amount: parts.creator,
      coCreatorAmount: 0n,
    });
    expect((await usdcOf(w, w.creator.address)) - creatorBefore).toBe(parts.creator);
    const again = expectOk(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]));
    expect(reserved(again)).toMatchObject({
      source: ReserveSource.CreatorShare,
      amount: 0n,
      coCreatorAmount: parts.coCreator,
    });
    for (const baker of [a, b]) expectOk(await send(w, [await settleEntryIx(w, campaign, baker.address)]));
    expectOk(await send(w, [await collectIx(w, campaign)]));
    expectOk(await send(w, [await prizeIx(w, campaign, w.creator.address)]));
    const rentPayer = readCampaign(w, campaign).rent_payer as Address;
    expectError(await send(w, [await closeIx(w, campaign, rentPayer)]), "CampaignNotSettled");
    setTokenState(w, coAta, 1);
    const paid = expectOk(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]));
    expect(paid.events.find((e) => e.name === "CreatorShareSettled")?.data).toMatchObject({
      amount: 0n,
      coCreatorAmount: parts.coCreator,
    });
    expect(tokenBalance(w, coAta)).toBe(parts.coCreator);
    expectError(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]), "AlreadySettled");
    expectOk(await send(w, [await closeIx(w, campaign, rentPayer)]));
  });
});
