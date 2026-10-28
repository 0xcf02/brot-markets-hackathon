/**
 * Purpose: what the Turbo's tests on the binary share (V5-PROGRAM-SPEC 1.0.5 section 5.7; Sprint 28): a join with the
 *          Turbo signed at its exact surcharge, an entry settled and checked against the SDK's payout mirror (its pot
 *          payout, its Turbo, the event), and a campaign's last steps checked on the Turbo's books (the fee with the
 *          Turbo fee, the close sweeping the Turbo's dust). Every transaction is built by the SDK's builders.
 * Version: 0.0.2 (Sprint 28's review: a house campaign's opener in the last steps)
 * Sprint:  28 (the Turbo pool)
 */
import { expect } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import {
  decodeCampaign,
  decodeEntry,
  entryAddress,
  entryOwed,
  SettleMode,
  turboOwed,
  turboSurcharge,
} from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
} from "@brot/sdk/tx";

import { DEFAULT_LIMITS, join, readCampaign } from "./flows";
import * as P from "./program";
import { accountData, balance, expectOk, send, type World } from "./setup";
import type { VoucherWorld } from "./vouchers";

/** The surcharge at the limits section's default rate, which every campaign here copies (5%). */
export const surcharge = (amount: bigint) => turboSurcharge(amount, DEFAULT_LIMITS.turbo_surcharge_bps);

/** A join of `amount` on `side` with the Turbo, signed at its exact surcharge; `expectedEntryTotal` is the retry guard. */
export const turboJoin = (
  w: World,
  baker: KeyPairSigner,
  campaign: Address,
  side: number,
  amount: bigint,
  before = 0n,
) => join(w, baker, campaign, { side, amount, expectedEntryTotal: before, maxTurboLamports: surcharge(amount) });

const campaignOf = (w: World, campaign: Address) =>
  decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) });

/**
 * Settles `baker`'s entry and holds it to the SDK's mirror: the baker gets its pot payout, its Turbo and the Entry's
 * rent; `EntrySettled` names the Turbo apart; `turbo_paid_out` grows by it. Returns the Turbo paid.
 */
export async function settledTurbo(w: World, campaign: Address, baker: Address): Promise<bigint> {
  const c = campaignOf(w, campaign);
  const entryAt = await entryAddress(campaign, baker);
  const entry = decodeEntry({ owner: P.PROGRAM_ID, data: accountData(w, entryAt) });
  const [owed, turbo] = [entryOwed(c, entry), turboOwed(c, entry)];
  const [rent, before, paidBefore] = [balance(w, entryAt), balance(w, baker), c.turboPaidOut];
  const sent = expectOk(await send(w, [await buildSettleEntry({ campaign, baker })]));
  expect(balance(w, baker) - before).toBe(owed.amount + turbo + rent);
  expect(sent.events.find((e) => e.name === "EntrySettled")?.data).toMatchObject({
    baker,
    amount: owed.amount,
    turboAmount: turbo,
  });
  expect(readCampaign(w, campaign).turbo_paid_out).toBe(paidBefore + turbo);
  return turbo;
}

/**
 * The share, the fee with the Turbo fee, the prize and the close once every entry is settled: `FeeCollected` names the
 * Turbo fee, and the close moves the Turbo's dust with the rest to the fee vault (I16, I6′). Returns the dust swept.
 * `opener` is who opened the campaign: the prize's recipient and the rent payer (the world's creator by default).
 */
export async function closesWithTurbo(
  w: VoucherWorld,
  campaign: Address,
  opener: Address = w.creator.address,
): Promise<bigint> {
  const c = readCampaign(w, campaign);
  if (c.settle_mode === SettleMode.Split && (c.creator_share as bigint) > 0n)
    expectOk(await send(w, [await buildSettleCreatorShare({ campaign, creator: w.creator.address })]));
  const collected = expectOk(await send(w, [await buildCollectFee({ campaign })]));
  const fee = collected.events.find((e) => e.name === "FeeCollected")?.data;
  expect(fee?.turboFee).toBe(c.turbo_fee);
  expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: opener })]));
  const after = readCampaign(w, campaign);
  const dust =
    (after.turbo_yes as bigint) +
    (after.turbo_no as bigint) -
    (after.turbo_paid_out as bigint) -
    (after.turbo_fee as bigint);
  const question = after.question as Address;
  expectOk(await send(w, [await buildCloseCampaign({ campaign, rentPayer: opener, question })]));
  expect([balance(w, campaign), balance(w, await P.vaultPda(campaign))]).toEqual([0n, 0n]);
  return dust;
}
