/**
 * Purpose: I12′ through settlement on the binary (V5-PROGRAM-SPEC section 5.3; Sprint 25): a house campaign, opened by
 *          the house opener, run to a Split. The snapshot computes its share like any creator's, at the
 *          `house_share_bps` it copied (P-1 and the viability rule apply); `settle_creator_share` refuses it to its
 *          stored creator, the house opener, before and after the fee is collected (`CreatorShareNotDue`);
 *          `collect_fee` moves the house fee and the whole share to the fee vault (`from_fee` never leaves the fee,
 *          `from_pot` joins it), names it in `FeeCollected.house_share` and marks the share settled, so the campaign
 *          closes, its rents back to the opener; `sweep_fees` takes it on to the fee recipient with the rest. In a
 *          one-sided pot no share exists (P-1). A house campaign is never counted as open (I7′). And a credit campaign's
 *          share, at its tier's rate, is its KOL's, paid by `settle_creator_share`. The HOUSE switch stops new house
 *          openings only (spec 6.1): one opened before still cancels, and one with entries still settles and closes.
 *          Runs after the SBF build.
 * Version: 0.1.0 (Sprint 25: the house share and the credit's; it replaces Sprint 23's walk of a team key's paid
 *          campaign, which a team key can no longer open)
 * Sprint:  23 (the scaffold's review round); 25
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { decodeEntry, entryAddress, ESCROW_RENT_FLOOR, SettleMode } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildCreatorCancelCampaign,
  buildFinalizeCampaign,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
  buildSweepFees,
  buildTallyLateJoins,
} from "@brot/sdk/tx";

import { DEFAULT_SWITCHES, join, readCampaign, readConfig } from "./flows";
import {
  creditOpened,
  grant,
  houseOpened,
  resolveNo,
  rolesWorld,
  tryHouseOpen,
  type RolesWorld,
} from "./free-openings";
import * as I from "./instructions";
import { rents } from "./opening";
import * as P from "./program";
import { accountData, balance, expectError, expectOk, fundedWallet, send, setTime } from "./setup";

const SOL = P.SOL;

/** NO after the deadline (the BTC price below the 110% target), every baker tallied, then the window ended. */
async function resolveNoAndFinalize(w: RolesWorld, campaign: Address, bakers: KeyPairSigner[]) {
  await resolveNo(w, campaign);
  for (const baker of bakers) {
    const entry = decodeEntry({
      owner: P.PROGRAM_ID,
      data: accountData(w, await entryAddress(campaign, baker.address)),
    });
    const from = entry.joinsTallied;
    expectOk(await send(w, [await buildTallyLateJoins({ campaign, baker: baker.address, from, to: entry.joinCount })]));
  }
  setTime(w.client, (readCampaign(w, campaign).review_ends_at as bigint) + 1n);
  expectOk(await send(w, [await buildFinalizeCampaign({ campaign })]));
}

describe("a house campaign's share is Brot's (I12′)", () => {
  test("a Split: the share to the fee vault with the fee, refused to its creator, marked settled; then the close", async () => {
    const w = await rolesWorld();
    const { campaign, vault } = await houseOpened(w, w.opener);
    const [yes, no] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: SOL }));
    expectOk(await join(w, no, campaign, { side: P.Side.No, amount: 2n * SOL }));
    expect((await readConfig(w)).open_campaigns).toBe(0);
    await resolveNoAndFinalize(w, campaign, [yes, no]);

    // NO wins 2 SOL against 1: Brot's 10% of the losing side, the house share 1% of the pot, all from the pot.
    const [fee, share] = [SOL / 10n, (3n * SOL) / 100n];
    expect(readCampaign(w, campaign)).toMatchObject({
      ...{ settle_mode: SettleMode.Split, outcome: P.Outcome.No, fee_total: fee, creator_share: share },
      ...{ creator_share_from_fee: 0n, distributable: 3n * SOL - fee - share, creator_share_settled: false },
    });
    const refusedShare = async () =>
      expectError(
        await send(w, [await buildSettleCreatorShare({ campaign, creator: w.opener.address })]),
        "CreatorShareNotDue",
      );
    await refusedShare();

    const openerBefore = balance(w, w.opener.address);
    for (const baker of [yes, no])
      expectOk(await send(w, [await buildSettleEntry({ campaign, baker: baker.address })]));
    expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: w.opener.address })]));
    const feeVault = await P.feeVaultPda();
    const vaultBefore = balance(w, feeVault);
    const collected = expectOk(await send(w, [await buildCollectFee({ campaign })]));
    expect(collected.events.find((e) => e.name === "FeeCollected")?.data).toMatchObject({
      amount: fee + share,
      houseShare: share,
      openingFeeKept: 0n,
    });
    expect(balance(w, feeVault) - vaultBefore).toBe(fee + share);
    expect(readCampaign(w, campaign)).toMatchObject({ fee_collected: true, creator_share_settled: true });
    await refusedShare();
    // The opener gets back the three rents and nothing else (I14′).
    const question = readCampaign(w, campaign).question as Address;
    expectOk(await send(w, [await buildCloseCampaign({ campaign, rentPayer: w.opener.address, question })]));
    const rent = rents(w);
    expect(balance(w, w.opener.address) - openerBefore).toBe(rent.campaign + rent.vault + rent.question);
    expect([balance(w, campaign), balance(w, vault), balance(w, question)]).toEqual([0n, 0n, 0n]);

    // The share leaves the fee vault with the rest, to the fee recipient: no wallet or role of its own.
    const recipient = (await readConfig(w)).fee_recipient as Address;
    const before = balance(w, recipient);
    expectOk(await send(w, [await buildSweepFees({ feeRecipient: recipient })]));
    // All but the escrows' rent floor, which the SOL sweep leaves (Sprint 29b's review).
    expect(balance(w, recipient) - before).toBeGreaterThanOrEqual(fee + share - ESCROW_RENT_FLOOR);
  });

  test("a one-sided pot: no share at all (P-1), nothing for the house but the one-sided fees", async () => {
    const w = await rolesWorld();
    const { campaign } = await houseOpened(w, w.team);
    const [first, second] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, first, campaign, { side: P.Side.No, amount: SOL }));
    expectOk(await join(w, second, campaign, { side: P.Side.No, amount: SOL }));
    await resolveNoAndFinalize(w, campaign, [first, second]);
    expect(readCampaign(w, campaign)).toMatchObject({
      settle_mode: SettleMode.OneSided,
      creator_share: 0n,
      creator_share_settled: true,
    });
    for (const baker of [first, second])
      expectOk(await send(w, [await buildSettleEntry({ campaign, baker: baker.address })]));
    const collected = expectOk(await send(w, [await buildCollectFee({ campaign })]));
    // The first baker is exempt from the one-sided fee; the second pays 1% of its entry.
    expect(collected.events.find((e) => e.name === "FeeCollected")?.data).toMatchObject({
      amount: SOL / 100n,
      houseShare: 0n,
    });
  });

  test("the HOUSE switch off stops new openings only: earlier ones still cancel and settle (spec 6.1)", async () => {
    const w = await rolesWorld();
    const fresh = await houseOpened(w, w.opener);
    const { campaign } = await houseOpened(w, w.team);
    const [yes, no] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: SOL }));
    expectOk(await join(w, no, campaign, { side: P.Side.No, amount: 2n * SOL }));
    const off = { ...DEFAULT_SWITCHES, features_enabled: DEFAULT_SWITCHES.features_enabled & ~32 };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, off)]));
    expectError((await tryHouseOpen(w, w.opener)).sent, "FeatureDisabled");
    expectOk(await send(w, [await buildCreatorCancelCampaign({ canceller: w.opener, campaign: fresh.campaign })]));
    await resolveNoAndFinalize(w, campaign, [yes, no]);
    for (const baker of [yes, no])
      expectOk(await send(w, [await buildSettleEntry({ campaign, baker: baker.address })]));
    expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: w.team.address })]));
    expectOk(await send(w, [await buildCollectFee({ campaign })]));
    const question = readCampaign(w, campaign).question as Address;
    expectOk(await send(w, [await buildCloseCampaign({ campaign, rentPayer: w.team.address, question })]));
  });
});

describe("a credit campaign's share is its KOL's", () => {
  test("a Split pays the Batch's 1.2% to the KOL at settle_creator_share; collect_fee takes the fee alone", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 0, batch: 1 }));
    const { campaign } = await creditOpened(w, w.kol, { tier: P.Tier.Batch });
    const [yes, no] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: SOL }));
    expectOk(await join(w, no, campaign, { side: P.Side.No, amount: 2n * SOL }));
    await resolveNoAndFinalize(w, campaign, [yes, no]);
    // NO wins 2 SOL against 1: Brot's 10% of the losing side; the KOL's 1.2% of the 3 SOL pot, from the pot.
    const [fee, share] = [SOL / 10n, (3n * SOL * 120n) / 10_000n];
    expect(readCampaign(w, campaign)).toMatchObject({
      ...{ settle_mode: SettleMode.Split, fee_total: fee, creator_share: share, creator_share_from_fee: 0n },
      creator_share_settled: false,
    });
    const before = balance(w, w.kol.address);
    expectOk(await send(w, [await buildSettleCreatorShare({ campaign, creator: w.kol.address })]));
    expect(balance(w, w.kol.address) - before).toBe(share);
    for (const baker of [yes, no])
      expectOk(await send(w, [await buildSettleEntry({ campaign, baker: baker.address })]));
    const collected = expectOk(await send(w, [await buildCollectFee({ campaign })]));
    expect(collected.events.find((e) => e.name === "FeeCollected")?.data).toMatchObject({
      amount: fee,
      houseShare: 0n,
    });
  });
});
