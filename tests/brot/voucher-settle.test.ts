/**
 * Purpose: a voucher's principal through settlement on the binary (V5-PROGRAM-SPEC 1.0.4 sections 5.8 and 8; Sprint
 *          27): `settle_entry` sends the fee vault, never the baker, the voucher principal of what it refunds (I20): in
 *          a Refund (a stale-feed void) the voucher's part whole; in OneSided the voucher's share of the net refund
 *          (the first baker, exempt, gets its own part exactly, I4′); a late voucher join's principal whole; and in a
 *          Split a winning voucher entry is the baker's win as any other. Each payout and each part sent to the fee
 *          vault equals the SDK's `entryOwed`, `EntrySettled.voucher_to_fee` and the campaign's `voucher_to_fee` name
 *          it, and the campaign then closes on its books (I1′, I5′). Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { decodeCampaign, decodeEntry, entryAddress, entryOwed, SettleMode } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
} from "@brot/sdk/tx";

import { BTC_PRICE, join, readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import { setBtc } from "./invariant-harness";
import { resolveWith } from "./price-support";
import * as P from "./program";
import { accountData, balance, expectOk, fundedWallet, now, send, setTime, type World } from "./setup";
import { load, opened, resolveVoid, spend, tallyAndFinalize, voucherWorld, type VoucherWorld } from "./vouchers";

const SOL = P.SOL;
/** The YES touch: the 110% target crossed by 1%. */
const TOUCH = (BTC_PRICE * 11n * 101n) / (10n * 100n);

/** Settles `baker`'s entry and checks it against the SDK: the baker's gain, the fee vault's, and the event. */
async function settled(w: World, campaign: Address, baker: Address, voucherToFee: bigint) {
  const c = decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) });
  const entryAt = await entryAddress(campaign, baker);
  const owed = entryOwed(c, decodeEntry({ owner: P.PROGRAM_ID, data: accountData(w, entryAt) }));
  expect(owed.voucherToFee).toBe(voucherToFee);
  const feeVault = await P.feeVaultPda();
  const rent = balance(w, entryAt);
  const [bakerBefore, feeBefore] = [balance(w, baker), balance(w, feeVault)];
  const sent = expectOk(await send(w, [await buildSettleEntry({ campaign, baker })]));
  expect(balance(w, baker) - bakerBefore).toBe(owed.amount + rent);
  expect(balance(w, feeVault) - feeBefore).toBe(voucherToFee);
  const event = sent.events.find((e) => e.name === "EntrySettled")?.data;
  expect(event).toMatchObject({ baker, amount: owed.amount, voucherToFee });
  return owed;
}

/** The fee, the prize and the close after every entry is settled: the books close on the vault (I1′). */
async function closes(w: VoucherWorld, campaign: Address) {
  if (readCampaign(w, campaign).settle_mode === SettleMode.Split)
    expectOk(await send(w, [await buildSettleCreatorShare({ campaign, creator: w.creator.address })]));
  expectOk(await send(w, [await buildCollectFee({ campaign })]));
  expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: w.creator.address })]));
  const question = readCampaign(w, campaign).question as Address;
  expectOk(await send(w, [await buildCloseCampaign({ campaign, rentPayer: w.creator.address, question })]));
  expect(balance(w, campaign)).toBe(0n);
}

/** A voucher of `lamports` loaded for `baker` at `nonce`, then spent on `side`. */
async function spent(
  w: VoucherWorld,
  baker: KeyPairSigner,
  campaign: Address,
  lamports: bigint,
  side: number,
  nonce = 0n,
) {
  expectOk(await load(w, w.voucherAuthority, baker.address, lamports, nonce));
  expectOk(await spend(w, baker, campaign, { nonce, side }));
}

describe("a voucher's principal never reaches its baker on a refund (I20)", () => {
  test("a Refund: the voucher's part whole to the fee vault, the baker's own part to the baker (I5′)", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    const other = await fundedWallet(w);
    await spent(w, w.baker, campaign, SOL, P.Side.Yes);
    expectOk(await join(w, w.baker, campaign, { side: P.Side.Yes, amount: 2n * SOL, expectedEntryTotal: SOL }));
    expectOk(await join(w, other, campaign, { side: P.Side.No, amount: SOL }));
    await resolveVoid(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address, other.address]);
    expect(readCampaign(w, campaign).settle_mode).toBe(SettleMode.Refund);

    expect((await settled(w, campaign, w.baker.address, SOL)).amount).toBe(2n * SOL);
    expect((await settled(w, campaign, other.address, 0n)).amount).toBe(SOL);
    expect(readCampaign(w, campaign)).toMatchObject({ voucher_yes: SOL, voucher_to_fee: SOL });
    await closes(w, campaign);
  });

  test("OneSided: the voucher pays its share of the fee; the first baker gets its own part exactly (I4′)", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    const second = await fundedWallet(w);
    // The first baker: 1 SOL from a voucher, then 3 SOL of its own; exempt from the one-sided fee.
    await spent(w, w.baker, campaign, SOL, P.Side.Yes);
    expectOk(await join(w, w.baker, campaign, { side: P.Side.Yes, amount: 3n * SOL, expectedEntryTotal: SOL }));
    // Another baker on the same side: 2 SOL from a voucher, 2 SOL of its own; it pays 1% on its 4 SOL.
    await spent(w, second, campaign, 2n * SOL, P.Side.Yes, 1n);
    expectOk(await join(w, second, campaign, { side: P.Side.Yes, amount: 2n * SOL, expectedEntryTotal: 2n * SOL }));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address, second.address]);
    expect(readCampaign(w, campaign).settle_mode).toBe(SettleMode.OneSided);

    expect((await settled(w, campaign, w.baker.address, SOL)).amount).toBe(3n * SOL);
    // Net refund 4 SOL less 1% = 3.96 SOL; the baker paid half of it itself: 1.98 SOL each way.
    const owed = await settled(w, campaign, second.address, 1_980_000_000n);
    expect([owed.amount, owed.oneSidedFee]).toEqual([1_980_000_000n, 40_000_000n]);
    await closes(w, campaign);
  });

  test("a Split: a winning voucher entry is the baker's win; a losing one is lost as any other", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    const loser = await fundedWallet(w);
    await spent(w, w.baker, campaign, SOL, P.Side.No);
    await spent(w, loser, campaign, SOL, P.Side.Yes, 1n);
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address, loser.address]);
    expect(readCampaign(w, campaign).settle_mode).toBe(SettleMode.Split);
    const won = await settled(w, campaign, w.baker.address, 0n);
    expect(won.amount).toBeGreaterThan(SOL);
    expect((await settled(w, campaign, loser.address, 0n)).amount).toBe(0n);
    await closes(w, campaign);
  });

  test("a late voucher join: its principal whole to the fee vault, in a Split as in any mode", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    const [no, late] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, w.baker, campaign, { side: P.Side.Yes, amount: 2n * SOL }));
    expectOk(await join(w, no, campaign, { side: P.Side.No, amount: SOL }));
    // The late baker spends its voucher; the YES proof is dated at that join, so the join is late (question 7).
    setTime(w.client, now(w.client) + 10n);
    setBtc(w, BTC_PRICE, now(w.client) - 5n);
    const at = now(w.client);
    await spent(w, late, campaign, SOL, P.Side.No);
    setBtc(w, TOUCH, at);
    expectOk(await resolveWith(w, campaign));
    setTime(w.client, at + 61n);
    await tallyAndFinalize(w, campaign, [w.baker.address, no.address, late.address]);
    expect(readCampaign(w, campaign)).toMatchObject({
      ...{ outcome: P.Outcome.Yes, settle_mode: SettleMode.Split, late_no: SOL },
      ...{ voucher_no: SOL, late_voucher_no: SOL },
    });
    expect((await settled(w, campaign, late.address, SOL)).amount).toBe(0n);
    await settled(w, campaign, w.baker.address, 0n);
    await settled(w, campaign, no.address, 0n);
    await closes(w, campaign);
  });
});
