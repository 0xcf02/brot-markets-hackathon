/**
 * Purpose: the Codama spike (T9): the Kit client rendered from the Shank IDL
 *          (packages/sdk/src/idl/generated) against the hand-written kit. Without the program: every
 *          instruction encodes to the kit's bytes and slots, every account and event decodes as the
 *          kit decodes it. With the program (Wave 2): admin_set_team built by Codama runs in LiteSVM
 *          and Codama's generated fetch decodes GlobalConfig as tests/brot/structs.ts does.
 * Version: 0.0.6 (Sprint 43: the pool window's two, ./codama-43.ts; 0.0.5, Sprint 25: the four built,
 *          ./codama-25.ts; 0.0.4, the creator's cancel; 0.0.3, Sprint 23's scaffold: the seventeen stubs,
 *          ./codama-stubs.ts)
 * Sprint:  02 (pot core on Pinocchio), lane F; the five instructions of the scaffold of Sprints 14–15 (2026-10-13); 23;
 *          25; 43
 */
import { describe, expect, test } from "bun:test";
import { address, generateKeyPairSigner, type Instruction, type ReadonlyUint8Array } from "@solana/kit";

import * as C from "../../packages/sdk/src/idl/generated";
import { EVENTS } from "./events";
import {
  DEFAULT_LIMITS,
  DEFAULT_PARAMS,
  DEFAULT_SCHEDULE,
  DEFAULT_SWITCHES,
  DEFAULT_TIERS,
  initConfig,
  sdkSections,
  sdkValue,
} from "./flows";
import { defaultFormats } from "./formats-kit";
import { codamaPairs25 } from "./codama-25";
import { codamaPairs26 } from "./codama-26";
import { codamaPairs27 } from "./codama-27";
import { codamaPairs30 } from "./codama-30";
import { codamaPairs43 } from "./codama-43";
import { POOL_WINDOW } from "./pool-window-kit";
import { codamaStubPairs } from "./codama-stubs";
import { camel, IDL, normalized, sampleBytes } from "./idl";
import * as I from "./instructions";
import * as IL from "./instructions-14-15";
import * as IS from "./instructions-settlement";
import { decode, type Layout } from "./layouts";
import { escrowPda, escrowReleaseIx } from "./escrow-kit";
import { ataOf, feeVaultTokenPda, setUsdcIx, SPL_TOKEN } from "./usdc-kit";
import * as P from "./program";
import { cancelCampaignIx, questionMarkerOf } from "./question";
import { accountData, createWorld, expectOk, fundedWallet, send } from "./setup";
import * as S from "./structs";

/** The all-zero key, which fills the unused team slots. */
const ZERO = address("11111111111111111111111111111111");
const params = Object.fromEntries(
  Object.entries(DEFAULT_PARAMS).map(([key, value]) => [camel(key), value]),
) as unknown as C.CreationParamsArgs;

/** What the program sees of an instruction: its data and its slots with their roles. */
const shape = (ix: Instruction) => ({
  data: Array.from(ix.data ?? []),
  accounts: (ix.accounts ?? []).map((a) => [a.address, a.role]),
});

// Any of Codama's fixed-size codecs; `any` lets one list hold accounts and events alike.
// Sprint 44: the formats section, with its zero reserve, as both builders take it.
const FORMATS = { ...defaultFormats(), _reserved: new Uint8Array(14) };

type AnyCodec = { encode(value: any): ReadonlyUint8Array; decode(bytes: Uint8Array): unknown };

describe("codama client matches the test kit", () => {
  test("every instruction encodes to the kit's data and slots", async () => {
    const who = await generateKeyPairSigner();
    const [config, feeVault, programData] = [await P.configPda(), await P.feeVaultPda(), await P.programDataPda()];
    const id = 7n;
    const campaign = await P.campaignPda(id);
    const vault = await P.vaultPda(campaign);
    const entry = await P.entryPda(campaign, who.address);
    const metricAccount = P.BTC_USD_ACCOUNT;
    const open = {
      id,
      feedId: P.BTC_USD_FEED_ID,
      target: -5n,
      deadlineAt: 1_800_000_000n,
      tier: P.Tier.Batch,
      epoch: 3n,
      expectedParamsVersion: 2,
    };
    const join = {
      amount: 25_000_000n,
      minReturnBps: 12_345,
      expectedEntryTotal: 10_000_000n,
      maxTurboLamports: 1_250_000n,
    };
    const accounts = { config, campaign, vault, metricAccount };
    // Sprints 14 and 15: the admin's decision and a sealed entry.
    const decide = { voidReason: P.VoidReason.TeamOutsideCause, noteHash: new Uint8Array(32).fill(7) };
    const sealed = {
      entryUsd: 750n,
      maxLamports: 9n * P.SOL,
      minReturnBps: 12_345,
      expectedEntryTotal: 10_000_000n,
      expectedParamsVersion: 5,
    };
    const sealedFee = await P.sealedFeePda(campaign, who.address);
    const sections = sdkSections();
    const pairs: [Instruction, Instruction][] = [
      [
        C.getAdminInitializeConfigInstruction({
          authority: who,
          config,
          feeVault,
          programData,
          admin: who.address,
          feeRecipient: who.address,
          recipient: who.address,
          params,
          ...sdkSections(),
        }),
        await I.initializeConfigIx({
          authority: who,
          admin: who.address,
          feeRecipient: who.address,
          params: DEFAULT_PARAMS,
        }),
      ],
      [
        C.getAdminSetTeamInstruction({ admin: who, config, teamLen: 1, team: [who.address, ZERO, ZERO, ZERO, ZERO] }),
        await I.setTeamIx(who, [who.address]),
      ],
      [
        C.getAdminSetCreationParamsInstruction({ admin: who, config, creationParams: params }),
        await I.setCreationParamsIx(who, DEFAULT_PARAMS),
      ],
      [
        C.getAdminSetFeeRecipientInstruction({ admin: who, config, feeRecipient: who.address, recipient: who.address }),
        await I.setFeeRecipientIx(who, who.address),
      ],
      [
        C.getAdminTransferAdminInstruction({ admin: who, config, newAdmin: who.address }),
        await I.transferAdminIx(who, who.address),
      ],
      [C.getAdminAcceptAdminInstruction({ newAdmin: who, config }), await I.acceptAdminIx(who)],
      [C.getTeamPauseEntriesInstruction({ teamMember: who, config }), await I.pauseEntriesIx(who)],
      [C.getAdminResumeEntriesInstruction({ admin: who, config }), await I.resumeEntriesIx(who)],
      [
        C.getUserOpenCampaignInstruction({
          creator: who,
          ...accounts,
          question: await questionMarkerOf({ ...open, kind: 0, direction: 1, metric: metricAccount }),
          solUsdPrice: P.SOL_USD_ACCOUNT,
          ...open,
          currency: C.Currency.Sol,
          coCreator: P.SYSTEM_PROGRAM_ID,
          coCreatorShareBps: 0,
          kind: C.ReaderKind.PriceTouch,
          direction: C.Direction.Below,
          maxLamports: 9n * P.SOL,
        }),
        await I.openCampaignIx(who, { ...open, direction: P.Direction.Below, maxLamports: 9n * P.SOL }),
      ],
      [
        C.getUserJoinCampaignInstruction({
          baker: who,
          ...accounts,
          entry,
          join: await P.joinPda(campaign, who.address, 0),
          solUsdPrice: P.SOL_USD_ACCOUNT,
          side: C.Side.No,
          ...join,
        }),
        await I.joinCampaignIx(who, campaign, metricAccount, { side: P.Side.No, ...join }),
      ],
      [
        C.getResolveCampaignInstruction({ campaign, metricAccount, proofAccount: P.SOL_USD_ACCOUNT }),
        I.resolveCampaignIx(campaign, metricAccount, P.SOL_USD_ACCOUNT),
      ],
      [
        C.getTeamConfirmResultInstruction({ teamMember: who, config, campaign, signerEntry: entry }),
        await IS.teamConfirmResultIx(who, config, campaign),
      ],
      [
        C.getTeamVoidCampaignInstruction({
          teamMember: who,
          config,
          campaign,
          signerEntry: entry,
          reason: 1,
          noteHash: new Uint8Array(32),
        }),
        await IS.teamVoidCampaignIx(who, config, campaign, { reason: 1, noteHash: new Uint8Array(32) }),
      ],
      [
        C.getTeamOpenContestInstruction({ teamMember: who, config, campaign, signerEntry: entry, stage: 2 }),
        await IS.teamOpenContestIx(who, config, campaign, 2),
      ],
      [C.getFinalizeCampaignInstruction({ campaign, config }), IS.finalizeCampaignIx(campaign, config)],
      [
        C.getTallyLateJoinsInstruction({ campaign, entry, baker: who.address }),
        IS.tallyLateJoinsIx(who.address, campaign, entry, []),
      ],
      [
        C.getSettleEntryInstruction({ entry, campaign, vault, baker: who.address, feeVault }),
        IS.settleEntryIx(entry, campaign, vault, who.address, feeVault),
      ],
      [
        C.getSettleCreatorShareInstruction({ campaign, vault, creator: who.address }),
        IS.settleCreatorShareIx(campaign, vault, who.address),
      ],
      [C.getCollectFeeInstruction({ campaign, vault, feeVault }), IS.collectFeeIx(campaign, vault, feeVault)],
      [
        C.getSettlePrizeInstruction({ campaign, vault, recipient: who.address }),
        IS.settlePrizeIx(campaign, vault, who.address),
      ],
      [
        C.getCloseCampaignInstruction({ campaign, vault, question: campaign, rentPayer: who.address, feeVault }),
        IS.closeCampaignIx(campaign, vault, who.address, feeVault),
      ],
      [
        C.getCreatorCancelCampaignInstruction({ canceller: who, config, campaign }),
        await cancelCampaignIx(who, campaign),
      ],
      [
        C.getSweepFeesInstruction({ config, feeVault, feeRecipient: who.address }),
        IS.sweepFeesIx(config, feeVault, who.address),
      ],
      [
        C.getUserLinkReferrerInstruction({
          referee: who,
          referralLink: await P.referralLinkPda(who.address),
          referrer: metricAccount,
        }),
        await IL.userLinkReferrerIx(who, metricAccount),
      ],
      [
        C.getRereadCampaignInstruction({ campaign, config, metricAccount, proofAccount: P.SOL_USD_ACCOUNT }),
        IL.rereadCampaignIx(campaign, config, metricAccount, P.SOL_USD_ACCOUNT),
      ],
      [
        C.getAdminDecideContestInstruction({
          admin: who,
          config,
          campaign,
          ...decide,
          decision: C.ContestDecision.Void,
        }),
        IL.adminDecideContestIx(who, config, campaign, { ...decide, decision: P.ContestDecision.Void }),
      ],
      [
        C.getSponsorJoinCampaignInstruction({
          sponsor: who,
          ...accounts,
          entry,
          join: await P.joinPda(campaign, who.address, 0),
          solUsdPrice: P.SOL_USD_ACCOUNT,
          sealedFee,
          side: C.Side.No,
          ...sealed,
        }),
        await IL.sponsorJoinCampaignIx(who, campaign, metricAccount, { side: P.Side.No, ...sealed }),
      ],
      [
        C.getSettleSealedFeeInstruction({ sealedFee, campaign, sponsor: who.address, feeVault }),
        IL.settleSealedFeeIx(sealedFee, campaign, who.address, feeVault),
      ],
      // Sprint 23: the six v2 section setters.
      [
        C.getAdminSetTiersInstruction({ admin: who, config, tierTable: sections.tiers }),
        await I.setTiersIx(who, DEFAULT_TIERS),
      ],
      [
        C.getAdminSetScheduleInstruction({ admin: who, config, scheduleParams: sections.schedule }),
        await I.setScheduleIx(who, DEFAULT_SCHEDULE),
      ],
      [
        C.getAdminSetLimitsInstruction({
          ...{ admin: who, config, limits: sections.limits },
          fornada: { stakeMinUsd: 1, stakeMaxUsd: 100, rolloverCapLamports: 0n },
        }),
        await I.setLimitsIx(who, DEFAULT_LIMITS),
      ],
      [
        C.getAdminSetRolesInstruction({
          admin: who,
          config,
          roleKeys: { creditsAuthority: who.address, houseOpener: who.address, voucherAuthority: who.address },
        }),
        await I.setRolesIx(who, {
          credits_authority: who.address,
          house_opener: who.address,
          voucher_authority: who.address,
        }),
      ],
      [
        C.getAdminSetSwitchesInstruction({ admin: who, config, switches: sections.switches }),
        await I.setSwitchesIx(who, DEFAULT_SWITCHES),
      ],
      [
        C.getAdminSetKindParamsInstruction({
          admin: who,
          config,
          kindParams: { slots: [9n, 0n, 0n, 0n, 0n, 0n, 0n, 1n] },
        }),
        await I.setKindParamsIx(who, { slots: [9n, 0n, 0n, 0n, 0n, 0n, 0n, 1n] }),
      ],
      // Sprint 23's scaffold: the stubs not built yet; Sprint 25's four, built.
      ...(await codamaStubPairs(who)),
      ...(await codamaPairs25(who)),
      ...(await codamaPairs26(who)),
      ...(await codamaPairs27(who)),
      // Sprint 30: the Fornada's five.
      ...(await codamaPairs30(who)),
      // Sprint 29: the USDC mint, set once.
      [
        C.getAdminSetUsdcInstruction({
          ...{ admin: who, config, usdcMint: who.address, feeVault: await P.feeVaultPda() },
          ...{ feeVaultToken: await feeVaultTokenPda(who.address), tokenProgram: SPL_TOKEN },
        }),
        await setUsdcIx(who, who.address),
      ],
      // Sprint 29b: an escrow paid out; placeholders for the source and the mint, only the shape is compared.
      [
        C.getEscrowReleaseInstruction({
          ...{ escrow: await escrowPda(config, who.address, who.address), source: config, recipient: who.address },
          ...{ recipientToken: await ataOf(who.address, who.address), mint: who.address },
          ...{ feeVault: await P.feeVaultPda(), tokenProgram: SPL_TOKEN },
        }),
        await escrowReleaseIx(config, who.address, who.address),
      ],
      // Sprint 43: the pool window's track and close.
      ...(await codamaPairs43(who)),
      // Sprint 44: the formats section's setter (its other 26 are the stubs above).
      [
        C.getAdminSetFormatsInstruction({ admin: who, config, formatsSection: sdkValue(FORMATS) as never }),
        await I.setFormatsIx(who, FORMATS),
      ],
    ];
    expect(pairs.length).toBe(IDL.instructions.length);
    for (const [codama, kit] of pairs) {
      expect(shape(codama)).toEqual(shape(kit));
      const name = C.BrotMarketsInstruction[C.identifyBrotMarketsInstruction(codama.data ?? new Uint8Array())];
      expect(kit.data?.[0]).toBe(IDL.instructions.find((ix) => ix.name === name)?.discriminant.value);
    }
  });

  test("every account and event decodes as the kit decodes it and encodes back to its bytes", () => {
    const cases: [string, Layout, AnyCodec][] = [
      ["GlobalConfig", S.GLOBAL_CONFIG, C.getGlobalConfigCodec()],
      ["Campaign", S.CAMPAIGN, C.getCampaignCodec()],
      ["Entry", S.ENTRY, C.getEntryCodec()],
      ["CreationParams", S.CREATION_PARAMS, C.getCreationParamsCodec()],
      ["ConfigInitialized", EVENTS.ConfigInitialized.layout, C.getConfigInitializedCodec()],
      ["ConfigChanged", EVENTS.ConfigChanged.layout, C.getConfigChangedCodec()],
      ["EntriesPaused", EVENTS.EntriesPaused.layout, C.getEntriesPausedCodec()],
      ["EntriesResumed", EVENTS.EntriesResumed.layout, C.getEntriesResumedCodec()],
      ["CampaignOpened", EVENTS.CampaignOpened.layout, C.getCampaignOpenedCodec()],
      ["EntryAdded", EVENTS.EntryAdded.layout, C.getEntryAddedCodec()],
      ["CampaignResolved", EVENTS.CampaignResolved.layout, C.getCampaignResolvedCodec()],
      // Sprint 43: the pool window (its u128 cumulative prices) and its two events.
      ["PoolWindow", POOL_WINDOW, C.getPoolWindowCodec()],
      ["PoolWindowTracked", EVENTS.PoolWindowTracked.layout, C.getPoolWindowTrackedCodec()],
      ["PoolWindowClosed", EVENTS.PoolWindowClosed.layout, C.getPoolWindowClosedCodec()],
    ];
    for (const [name, layout, codec] of cases) {
      const bytes = sampleBytes(name);
      const value = codec.decode(bytes);
      expect([name, normalized(value)]).toEqual([name, normalized(decode(layout, bytes))]);
      expect([name, Array.from(codec.encode(value))]).toEqual([name, Array.from(bytes)]);
    }
  });
});

describe("codama spike round-trip", () => {
  test("admin_set_team built by codama runs, and codama fetches GlobalConfig as the kit decodes it", async () => {
    const w = await createWorld();
    const { admin } = await initConfig(w);
    const team = [await fundedWallet(w), await fundedWallet(w)];
    const config = await P.configPda();
    const members = [...team.map((t) => t.address), ZERO, ZERO, ZERO];
    const ix = C.getAdminSetTeamInstruction({ admin, config, teamLen: team.length, team: members });
    const sent = expectOk(await send(w, [ix]));
    expect(sent.events.map((e) => e.name)).toEqual(["ConfigChanged"]);
    const fetched = await C.fetchGlobalConfig(w.client.rpc, config);
    expect(normalized(fetched.data)).toEqual(normalized(decode(S.GLOBAL_CONFIG, accountData(w, config))));
    expect([fetched.data.teamLen, fetched.data.team.slice(0, 2), fetched.data.admin]).toEqual([
      2,
      team.map((t) => t.address),
      admin.address,
    ]);
    console.log(`codama spike: admin_set_team ran in ${sent.computeUnits} CU; GlobalConfig fetched by codama`);
  });
});
