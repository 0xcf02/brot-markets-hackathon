/**
 * Purpose: every builder of `@brot/sdk/tx` against the test kit's hand-written builder of the same
 *          instruction (which tests/brot/idl.test.ts checks against the IDL and every LiteSVM test sends):
 *          the same data bytes and the same slots with the same roles, for every instruction. Needs
 *          no binary.
 * Version: 0.1.4 (Sprint 43: the pool window's two, 53 in all; 0.1.3, Sprint 26: the added prizes; 0.1.2, Sprint
 *          27: the seeder's entry and the vouchers)
 * Sprint:  05 (SDK); the scaffold of Sprints 14–15 (2026-10-13) names its five stubs, which have no builder yet;
 *          lane L15 adds the sealed entry's two; 26; 27; 43
 */
import { describe, expect, test } from "bun:test";
import { address, generateKeyPairSigner, type Instruction } from "@solana/kit";

import { ContestStage, NOT_BUILT } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";
import { IDL } from "../brot/idl";
import {
  DEFAULT_LIMITS,
  DEFAULT_PARAMS,
  DEFAULT_SCHEDULE,
  DEFAULT_SWITCHES,
  DEFAULT_TIERS,
  sdkFornada,
  sdkSections,
} from "../brot/flows";
import { camel } from "../brot/idl";
import * as I from "../brot/instructions";
import * as IL from "../brot/instructions-14-15";
import * as I25 from "../brot/instructions-25";
import * as I26 from "../brot/instructions-26";
import * as I27 from "../brot/instructions-27";
import * as IS from "../brot/instructions-settlement";
import * as P from "../brot/program";
import { cancelCampaignIx } from "../brot/question";
import { escrowReleaseIx } from "../brot/escrow-kit";
import { sdkPairs30 } from "../brot/codama-30";
import { sdkPairs43 } from "../brot/codama-43";
import { setUsdcIx } from "../brot/usdc-kit";
import { FORMATS, formatsKit, UNSET } from "./formats-sample";
import { sdkPairs47, shape } from "./cake-pairs";
import { potSlots, sdkPairs49 } from "./pot-pairs";
import { sdkPairs50 } from "./pot-pairs-50";
import { stub, stubIx } from "../brot/stubs-v5";
import { adminSetLedgerIx, DATA_HASH, HASHES, ledgerPostIx } from "../brot/questions-ledger-kit";

/**
 * The scaffold's stubs (Sprint 23, after gate G0; before it, Sprints 14–15's): in the IDL, refused by the program with
 * `InstructionNotBuilt`, with no SDK builder until their sprints (`NOT_BUILT`). Each sprint deletes its own name when it
 * adds the builder and its pair below.
 */
// `AdminSetFormats` (78) has its builder since Sprint 44; the Cake's four (53, 54, 60, 61) since 47 (./cake-pairs.ts);
// the pot's eleven (55 to 59, 63 to 67, 77) since 49 (./pot-pairs.ts); its tally, snapshot, settlements and close (68, 70
// to 76) since 50 (./pot-pairs-50.ts).
// Sprint 52: `pot_guess_recount` (69) has its SDK builder now (lane qw's f1175813), so it leaves the list with NOT_BUILT's.
// Sprint 55: the program built `ledger_post` (62) and `admin_set_ledger` (79), and their SDK builders (lane qw, Part B) are paired below, so none waits.
const NO_BUILDER_YET: readonly string[] = NOT_BUILT;
/** A campaign's `question` when it stores no marker. */
const NO_QUESTION = address("11111111111111111111111111111111");
const params = Object.fromEntries(
  Object.entries(DEFAULT_PARAMS).map(([k, v]) => [camel(k), v]),
) as unknown as T.CreationParamsArgs;

describe("sdk builders match the test kit", () => {
  test("all 53 instructions: data and slots, or no builder yet for a stub", async () => {
    const who = await generateKeyPairSigner();
    const other = (await generateKeyPairSigner()).address;
    const id = 77n;
    const campaign = await P.campaignPda(id);
    const [config, vault, feeVault] = [await P.configPda(), await P.vaultPda(campaign), await P.feeVaultPda()];
    const open = {
      id,
      kind: P.ReaderKind.PriceTouch,
      direction: P.Direction.Below,
      feedId: P.BTC_USD_FEED_ID,
      target: 7_000_000_000_000n,
      deadlineAt: 1_800_000_000n,
      tier: P.Tier.Batch,
      maxLamports: 9n * P.SOL,
      epoch: 0n,
      expectedParamsVersion: 3,
    };
    // Sprint 25: a free opening's arguments (no tier, nothing to pay) and a grant of credits.
    const { tier: _tier, maxLamports: _bound, ...free } = open;
    const grant = {
      creator: other,
      loaf: 15,
      batch: 10,
      bakery: 5,
      level: 3,
      expiresAt: 1_805_155_200n,
      expectedRevision: 4,
    };
    const join = { side: P.Side.No, amount: 25_000_000n, minReturnBps: 12_345, expectedEntryTotal: 10_000_000n };
    // Sprint 27: a seeder's entry and a voucher's spend, every argument away from zero.
    const seed = {
      side: P.Side.No,
      usd: 750n,
      maxLamports: 9n * P.SOL,
      minReturnBps: 11,
      expectedEntryTotal: 3n,
      expectedParamsVersion: 4,
    };
    const spend = {
      side: P.Side.Yes,
      minReturnBps: 12,
      expectedEntryTotal: 4n,
      maxTurboLamports: 6n,
      nonce: 7n,
      loader: other,
    };
    const sealed = {
      side: P.Side.Yes,
      entryUsd: 750n,
      maxLamports: 9n * P.SOL,
      minReturnBps: 7,
      expectedEntryTotal: 3n,
      expectedParamsVersion: 4,
    };
    const pairs: [Promise<Instruction> | Instruction, Promise<Instruction> | Instruction][] = [
      [
        T.buildInitializeConfig({ authority: who, admin: other, feeRecipient: other, params, ...sdkSections() }),
        I.initializeConfigIx({ authority: who, admin: other, feeRecipient: other, params: DEFAULT_PARAMS }),
      ],
      [
        T.buildSetTeam({ cluster: "mainnet", admin: who, team: [other, who.address] }),
        I.setTeamIx(who, [other, who.address]),
      ],
      [T.buildSetCreationParams({ admin: who, params }), I.setCreationParamsIx(who, DEFAULT_PARAMS)],
      [T.buildSetFeeRecipient({ admin: who, feeRecipient: other }), I.setFeeRecipientIx(who, other)],
      [T.buildTransferAdmin({ cluster: "mainnet", admin: who, newAdmin: other }), I.transferAdminIx(who, other)],
      [T.buildAcceptAdmin({ cluster: "mainnet", newAdmin: who }), I.acceptAdminIx(who)],
      [T.buildPauseEntries({ teamMember: who }), I.pauseEntriesIx(who)],
      [T.buildResumeEntries({ admin: who }), I.resumeEntriesIx(who)],
      [T.buildOpenCampaign({ creator: who, args: open }), I.openCampaignIx(who, open)],
      [
        T.buildJoinCampaign({ baker: who, campaign, metricAccount: P.BTC_USD_ACCOUNT, ...join, joinIndex: 4 }),
        I.joinCampaignIx(who, campaign, P.BTC_USD_ACCOUNT, { ...join, joinIndex: 4 }),
      ],
      [
        T.buildResolveCampaign({ campaign, metricAccount: P.BTC_USD_ACCOUNT, proofAccount: other }),
        I.resolveCampaignIx(campaign, P.BTC_USD_ACCOUNT, other),
      ],
      [T.buildTeamConfirmResult({ teamMember: who, campaign }), await IS.teamConfirmResultIx(who, config, campaign)],
      [
        T.buildTeamVoidCampaign({ teamMember: who, campaign, reason: 5, noteHash: new Uint8Array(32).fill(9) }),
        await IS.teamVoidCampaignIx(who, config, campaign, { reason: 5, noteHash: new Uint8Array(32).fill(9) }),
      ],
      [
        T.buildTeamOpenContest({ teamMember: who, campaign, stage: ContestStage.Stage2 }),
        await IS.teamOpenContestIx(who, config, campaign, 2),
      ],
      [T.buildFinalizeCampaign({ campaign }), IS.finalizeCampaignIx(campaign, config)],
      [
        T.buildTallyLateJoins({ campaign, baker: other, from: 1, to: 3 }),
        IS.tallyLateJoinsIx(other, campaign, await P.entryPda(campaign, other), [
          await P.joinPda(campaign, other, 1),
          await P.joinPda(campaign, other, 2),
        ]),
      ],
      [
        T.buildSettleEntry({ campaign, baker: other }),
        IS.settleEntryIx(await P.entryPda(campaign, other), campaign, vault, other),
      ],
      [T.buildSettleCreatorShare({ campaign, creator: other }), IS.settleCreatorShareIx(campaign, vault, other)],
      [T.buildCollectFee({ campaign }), IS.collectFeeIx(campaign, vault, feeVault)],
      [T.buildSettlePrize({ campaign, recipient: other }), IS.settlePrizeIx(campaign, vault, other)],
      [
        T.buildCloseCampaign({ campaign, rentPayer: other, question: other }),
        IS.closeCampaignIx(campaign, vault, other, feeVault, other),
      ],
      [T.buildSweepFees({ feeRecipient: other }), IS.sweepFeesIx(config, feeVault, other)],
      [T.buildUserLinkReferrer({ referee: who, referrer: other }), IL.userLinkReferrerIx(who, other)],
      // Sprint 14, lane L14B: the contest's re-read and the admin's decision.
      [
        T.buildRereadCampaign({ campaign, metricAccount: P.BTC_USD_ACCOUNT, proofAccount: other }),
        IL.rereadCampaignIx(campaign, config, P.BTC_USD_ACCOUNT, other),
      ],
      [
        T.buildAdminDecideContest({
          admin: who,
          campaign,
          decision: P.ContestDecision.Void,
          voidReason: P.VoidReason.TeamHouseFailure,
          noteHash: new Uint8Array(32).fill(5),
        }),
        IL.adminDecideContestIx(who, config, campaign, {
          decision: P.ContestDecision.Void,
          voidReason: P.VoidReason.TeamHouseFailure,
          noteHash: new Uint8Array(32).fill(5),
        }),
      ],
      // Lane L15 (Sprint 15): the sealed entry and its fee's settlement.
      [
        T.buildSponsorJoinCampaign({
          sponsor: who,
          campaign,
          metricAccount: P.BTC_USD_ACCOUNT,
          ...sealed,
          joinIndex: 4,
        }),
        IL.sponsorJoinCampaignIx(who, campaign, P.BTC_USD_ACCOUNT, { ...sealed, joinIndex: 4 }),
      ],
      [
        T.buildSettleSealedFee({ campaign, sponsor: other }),
        IL.settleSealedFeeIx(await P.sealedFeePda(campaign, other), campaign, other, feeVault),
      ],
      // Sprint 23: the six v2 section setters.
      [T.buildSetTiers({ admin: who, tiers: sdkSections().tiers }), I.setTiersIx(who, DEFAULT_TIERS)],
      [T.buildSetSchedule({ admin: who, schedule: sdkSections().schedule }), I.setScheduleIx(who, DEFAULT_SCHEDULE)],
      [
        T.buildSetLimits({ admin: who, limits: sdkSections().limits, fornada: sdkFornada() }),
        I.setLimitsIx(who, DEFAULT_LIMITS),
      ],
      [
        T.buildSetRoles({
          cluster: "mainnet",
          admin: who,
          roles: { creditsAuthority: who.address, houseOpener: who.address, voucherAuthority: who.address },
        }),
        I.setRolesIx(who, {
          credits_authority: who.address,
          house_opener: who.address,
          voucher_authority: who.address,
        }),
      ],
      [T.buildSetSwitches({ admin: who, switches: sdkSections().switches }), I.setSwitchesIx(who, DEFAULT_SWITCHES)],
      [
        T.buildSetKindParams({ admin: who, kindParams: { slots: [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n] } }),
        I.setKindParamsIx(who, { slots: [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n] }),
      ],
      // Sprint 24: the creator's cancel.
      [T.buildCreatorCancelCampaign({ canceller: who, campaign }), cancelCampaignIx(who, campaign)],
      // Sprint 25: the Levain credits and the two free openings.
      [T.buildCreditsSet({ authority: who, grant }), I25.creditsSetIx(who, grant)],
      [
        T.buildCreditsClose({ authority: who, creator: other, rentPayer: who.address }),
        I25.creditsCloseIx(who, other, who.address),
      ],
      [
        T.buildOpenWithCredit({ creator: who, args: { ...free, tier: P.Tier.Batch } }),
        I25.openWithCreditIx(who, { ...open, tier: P.Tier.Batch }),
      ],
      [T.buildHouseOpenCampaign({ opener: who, args: free }), I25.houseOpenIx(who, open)],
      // Sprint 26: the added prizes.
      [
        T.buildSponsorAddPrize({ sponsor: who, campaign, usd: 750n, maxLamports: 9n, expectedParamsVersion: 4 }),
        I26.sponsorAddPrizeIx(who, campaign, { usd: 750n, maxLamports: 9n, expectedParamsVersion: 4 }),
      ],
      [T.buildSettleSponsorPrize({ campaign, sponsor: other }), I26.settleSponsorPrizeIx(campaign, other)],
      // Sprint 27: the seeder's entry and the vouchers.
      [
        T.buildSeederJoinCampaign({ seeder: who, campaign, metricAccount: P.BTC_USD_ACCOUNT, ...seed, joinIndex: 2 }),
        I27.seederJoinIx(who, campaign, P.BTC_USD_ACCOUNT, { ...seed, joinIndex: 2 }),
      ],
      [
        T.buildVoucherLoad({ loader: who, baker: other, lamports: 5n, nonce: 7n }),
        I27.voucherLoadIx(who, other, 5n, 7n),
      ],
      [
        T.buildJoinWithVoucher({ baker: who, campaign, metricAccount: P.BTC_USD_ACCOUNT, ...spend, joinIndex: 3 }),
        I27.joinWithVoucherIx(who, campaign, P.BTC_USD_ACCOUNT, { ...spend, joinIndex: 3 }),
      ],
      [
        T.buildVoucherReclaim({ voucher: await P.voucherPda(other, 7n), loader: who.address }),
        I27.voucherReclaimIx(await P.voucherPda(other, 7n), who.address),
      ],
      // Sprint 29: the USDC mint (the kit builds it in its own slot order, tests/brot/usdc-kit.ts).
      [T.buildSetUsdc({ admin: who, mint: other }), setUsdcIx(who, other)],
      // Sprint 29b: an escrow paid out (the kit builds it in its own slot order, tests/brot/escrow-kit.ts).
      [
        T.buildEscrowRelease({ source: other, recipient: who.address, mint: other }),
        escrowReleaseIx(other, who.address, other),
      ],
      // Sprint 30: the Fornada's five (tests/brot/codama-30.ts), the legs and the next Fornada after the listed slots.
      ...(await sdkPairs30(who)),
      // Sprint 43: the pool window's track and close (tests/brot/codama-43.ts).
      ...(await sdkPairs43(who)),
      ...(await sdkPairs47(who, other, campaign)),
      // Sprint 49: the pot's eleven (./pot-pairs.ts), against the kit's scaffold table.
      ...(await sdkPairs49(who, other)).map(([, sdk, kit]): [Instruction, Instruction] => [sdk, kit]),
      ...(await sdkPairs50(who, other)).map(([, sdk, kit]): [Instruction, Instruction] => [sdk, kit]),
      // Sprint 52: the typed guess's recount (69), against the kit's scaffold table.
      [
        T.buildPotGuessRecount({ pot: (await potSlots(who.address)).pot, radius: 0n }),
        stubIx(stub("PotGuessRecount"), who, { radius: 0n }, await potSlots(who.address)),
      ],
      // Sprint 55: R3's two (79 and 62), against the kit's own builders (tests/brot/questions-ledger-kit.ts).
      [
        T.buildAdminSetLedger({ admin: who, poster: other, allowlist: [HASHES[0], HASHES[1]] }),
        adminSetLedgerIx(who, other, [HASHES[0], HASHES[1]]),
      ],
      [
        T.buildLedgerPost({
          poster: who,
          owner: campaign,
          args: {
            ruleHash: HASHES[0],
            fromSlot: 5n,
            toSlot: 9n,
            totals: [7n, 0n],
            crossed: true,
            crossingSlot: 6n,
            crossingTime: 1_800_000_000n,
            dataHash: DATA_HASH,
          },
        }),
        ledgerPostIx(who, await P.cakePda(campaign), campaign, {
          rule_hash: HASHES[0],
          from_slot: 5n,
          to_slot: 9n,
          totals: [7n, 0n],
          crossed: true,
          crossing_slot: 6n,
          crossing_time: 1_800_000_000n,
          data_hash: DATA_HASH,
        }),
      ],
      // Sprint 44: the formats section (78), every field away from its default (./formats-sample.ts).
      [
        T.buildSetFormats({ admin: who, section: T.formatsSectionFrom(UNSET, FORMATS) }),
        I.setFormatsIx(who, formatsKit()),
      ],
    ];
    expect(NO_BUILDER_YET.filter((name) => !IDL.instructions.some((ix) => ix.name === name))).toEqual([]);
    expect(pairs.length).toBe(IDL.instructions.length - NO_BUILDER_YET.length);
    // A campaign that stores no marker (the zero address): the builder puts the campaign's own address in its slot.
    const none = await T.buildCloseCampaign({ campaign, rentPayer: other, question: NO_QUESTION });
    expect(none.accounts?.[2]?.address).toBe(campaign);
    for (const [sdk, kit] of pairs) expect(shape(await sdk)).toEqual(shape(await kit));
  });

  test("an opening of another kind names its metric account; the team gets five slots; ids are random u64", async () => {
    const who = await generateKeyPairSigner();
    const args = { id: 1n, kind: P.ReaderKind.SupplyAtMost, target: 1n, deadlineAt: 1n, tier: P.Tier.None };
    await expect(
      T.buildOpenCampaign({ creator: who, args: { ...args, maxLamports: 0n, expectedParamsVersion: 0 } }),
    ).rejects.toThrow("metric account");
    await expect(T.buildSetTeam({ cluster: "mainnet", admin: who, team: Array(6).fill(who.address) })).rejects.toThrow(
      "at most 5",
    );
    const ids = new Set(Array.from({ length: 64 }, () => T.randomCampaignId()));
    expect(ids.size).toBe(64);
    for (const id of ids) expect(id >= 0n && id < 1n << 64n).toBe(true);
  });
});
