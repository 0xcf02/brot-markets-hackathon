/**
 * Purpose: what the settlement tests of the added prizes share (V5-PROGRAM-SPEC 1.0.5 sections 5.5 and 8): a paid
 *          campaign with two third-party prizes, every entry settled, the creator's share, Brot's fee and the prize
 *          settled once after the vault is held to its books (I1′), one prize settled and checked against the SDK's
 *          figure and its event, and the close with what it sweeps to the fee vault. Split out of
 *          sponsor-settle.test.ts.
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes)
 */
import { expect } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { decodeCampaign, decodePrizeSponsor, SettleMode, sponsorPrizeReturnOf } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
} from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import * as P from "./program";
import {
  addPrize,
  heldBeforeFees,
  prizeParts,
  prizeRent,
  readPrize,
  settlePrize,
  vaultAboveRent,
  type PrizeWorld,
} from "./prizes";
import { accountData, balance, expectOk, send, type World } from "./setup";
import { opened } from "./vouchers";

/** Every entry of `bakers` settled; the sum of their payouts. */
export async function settleEntries(w: World, campaign: Address, bakers: readonly Address[]): Promise<bigint> {
  let paid = 0n;
  for (const baker of bakers) {
    const sent = expectOk(await send(w, [await buildSettleEntry({ campaign, baker })]));
    paid += sent.events.find((e) => e.name === "EntrySettled")?.data.amount as bigint;
  }
  return paid;
}

/** The vault held to its books first (I1′: the prizes' parts in, the payouts out); then the creator's share (a
 * Split), Brot's fee and the prize's flag, each settled once, to the creator the campaign stores. */
export async function settleCampaign(w: PrizeWorld, campaign: Address) {
  expect(await vaultAboveRent(w, campaign)).toBe(heldBeforeFees(w, campaign));
  const stored = readCampaign(w, campaign);
  const creator = stored.creator as Address;
  if (stored.settle_mode === SettleMode.Split)
    expectOk(await send(w, [await buildSettleCreatorShare({ campaign, creator })]));
  expectOk(await send(w, [await buildCollectFee({ campaign })]));
  expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: creator })]));
}

/** One sponsor's prize settled: what it got back besides the rent, the SDK's figure, the event's, the account gone. */
export async function settled(w: World, campaign: Address, sponsor: KeyPairSigner) {
  const at = await P.prizeSponsorPda(campaign, sponsor.address);
  const rent = balance(w, at);
  expect(rent).toBe(prizeRent(w));
  // What the SDK says the settlement will pay, from the two stored accounts alone.
  const said = sponsorPrizeReturnOf(
    decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) }),
    decodePrizeSponsor({ owner: P.PROGRAM_ID, data: accountData(w, at) }),
  );
  const before = balance(w, sponsor.address);
  const sent = expectOk(await settlePrize(w, campaign, sponsor.address));
  const back = balance(w, sponsor.address) - before - rent;
  expect(said.total).toBe(back);
  expect(sent.events[0]).toMatchObject({
    name: "SponsorPrizeSettled",
    data: { campaign, sponsor: sponsor.address, prize_returned: back, rent_returned: rent },
  });
  expect(await readPrize(w, campaign, sponsor.address)).toBeNull();
  return back;
}

/** Close: what it sweeps to the fee vault (the dust and the Brot parts no void returned), the campaign gone. */
export async function closed(w: PrizeWorld, campaign: Address): Promise<bigint> {
  const feeVault = await P.feeVaultPda();
  const before = balance(w, feeVault);
  const stored = readCampaign(w, campaign);
  const [question, rentPayer] = [stored.question as Address, stored.rent_payer as Address];
  const sent = expectOk(await send(w, [await buildCloseCampaign({ campaign, rentPayer, question })]));
  const swept = sent.events.find((e) => e.name === "CampaignClosed")?.data.surplusSwept as bigint;
  expect(balance(w, feeVault) - before).toBe(swept);
  expect([balance(w, campaign), balance(w, await P.vaultPda(campaign))]).toEqual([0n, 0n]);
  return swept;
}

/** A paid campaign with two third-party prizes, US$500 and US$1,000: their parts in all. */
export async function sponsored(w: PrizeWorld) {
  const { campaign } = await opened(w);
  const [a, b] = [prizeParts(w, campaign, 500n), prizeParts(w, campaign, 1_000n)];
  expectOk(await addPrize(w, w.sponsor, campaign, 500n));
  expectOk(await addPrize(w, w.second, campaign, 1_000n));
  return { campaign, a, b, pot: a.pot + b.pot, brot: a.brot + b.brot };
}
