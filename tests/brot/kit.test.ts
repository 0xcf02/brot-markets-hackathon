/**
 * Purpose: checks the test kit itself, without the program binary: addresses, layout sizes against
 *          the Rust structs, the codec, and the instruction shapes of the frozen contract.
 * Version: 0.1.2 (Sprint 43: the pool window's two events; 0.1.1, Sprint 27: the join's SOL/USD slot, the fee vault's
 *          address; 0.1.0, Sprint 23: the v2 sizes)
 * Sprint:  02 (pot core on Pinocchio); the Sprint 03 sizes and `resolve_campaign`; Sprint 04's three events of a
 *          team-finalized campaign; the two accounts, three argument layouts and five events of Sprints 14–15; 23; 27; 43
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner } from "@solana/kit";

import { openingLamports, DEFAULT_PARAMS } from "./flows";
import * as I from "./instructions";
import { POOL_WINDOW } from "./pool-window-kit";
import { decode, encode, layoutSize, offsetOf } from "./layouts";
import * as P from "./program";
import { EVENTS } from "./events";
import * as S from "./structs";
import * as SC from "./structs-config";
import * as SL from "./structs-14-15";

describe("test kit", () => {
  test("derives the program's and Pyth's addresses", async () => {
    expect(await P.eventAuthorityPda()).toBe(P.EVENT_AUTHORITY);
    expect(await P.feeVaultPda()).toBe(P.FEE_VAULT);
    expect(await P.sponsoredPriceAccount(P.SOL_USD_FEED_ID)).toBe(P.SOL_USD_ACCOUNT);
    expect(await P.sponsoredPriceAccount(P.BTC_USD_FEED_ID)).toBe(P.BTC_USD_ACCOUNT);
    expect(String(await P.programDataPda())).toBe("GsqsJVPQFNF6WrTZ2aKnbWXqYDxxGMrUjL1Jhf7t3rZC");
    expect(String(await P.configPda())).toBe("BAirtmhwg3uqKiLR5bAN6JJAj7Lh1v5JPQgTAedtFWxN");
  });

  test("layouts have the sizes of the Rust structs (programs/brot-markets/tests/layout.rs)", () => {
    expect(layoutSize(S.GLOBAL_CONFIG)).toBe(1_024);
    expect(layoutSize(S.CAMPAIGN)).toBe(1_024);
    expect(layoutSize(S.ENTRY)).toBe(192);
    expect(layoutSize(S.JOIN)).toBe(160);
    expect(layoutSize(S.CREATION_PARAMS)).toBe(80);
    expect(layoutSize(S.INITIALIZE_CONFIG_ARGS)).toBe(300);
    const sections = [SC.TIER_TABLE, SC.SCHEDULE_PARAMS, SC.LIMIT_PARAMS, SC.ROLE_KEYS, SC.SWITCHES, SC.KIND_PARAMS];
    expect(sections.map(layoutSize)).toEqual([49, 42, 57, 96, 8, 64]);
    expect(layoutSize(S.SET_TEAM_ARGS)).toBe(161);
    // Sprint 29: the currency, the co-creator and its split appended.
    expect(layoutSize(S.OPEN_CAMPAIGN_ARGS)).toBe(122);
    // Sprint 28: `max_turbo_lamports` appended.
    expect(layoutSize(S.JOIN_CAMPAIGN_ARGS)).toBe(29);
    expect(layoutSize(SL.REFERRAL_LINK)).toBe(96);
    expect(layoutSize(SL.SEALED_FEE)).toBe(112);
    // Sprint 43: Brot's copy of a pool's record (programs/brot-markets/tests/layout_v5.rs).
    expect(layoutSize(POOL_WINDOW)).toBe(464);
    expect(layoutSize(SL.LINK_REFERRER_ARGS)).toBe(32);
    expect(layoutSize(SL.DECIDE_CONTEST_ARGS)).toBe(34);
    expect(layoutSize(SL.SPONSOR_JOIN_ARGS)).toBe(33); // 29 + expected_params_version (lane L15, red team L2)
    const events = Object.fromEntries(Object.entries(EVENTS).map(([n, e]) => [n, layoutSize(e.layout)]));
    expect(events).toEqual({
      ConfigInitialized: 332,
      ConfigChanged: 735,
      EntriesPaused: 32,
      EntriesResumed: 32,
      CampaignOpened: 398,
      EntryAdded: 139,
      CampaignResolved: 140,
      ResultConfirmed: 73,
      CampaignVoided: 105,
      CampaignFinalized: 137,
      ReferralLinked: 80,
      CampaignReread: 77,
      ContestClosed: 106,
      SealedFeeHeld: 132,
      SealedFeeSettled: 81,
      // Sprint 23's scaffold (programs/brot-markets/tests/layout_v5_interface.rs).
      CreditsSet: 115,
      CreditsClosed: 104,
      CampaignCancelled: 75,
      SponsorPrizeAdded: 134,
      SponsorPrizeSettled: 88,
      VoucherLoaded: 120,
      VoucherUsed: 179,
      VoucherReclaimed: 120,
      // Sprint 30: the Fornada's (programs/brot-markets/tests/layout_fornada.rs).
      FornadaCreated: 193,
      TicketBought: 134,
      FornadaLegsRecorded: 43,
      FornadaSettled: 107,
      TicketSettled: 133,
      FornadaClosed: 97,
      // Sprint 43: the pool window's (events/pool_window.rs `zero_copy!`).
      PoolWindowTracked: 53,
      PoolWindowClosed: 104,
      // Sprint 44: the question expansion's (programs/brot-markets/tests/layout_questions.rs).
      CakeCreated: 664,
      CakeReleased: 72,
      PotOpened: 445,
      PotJoined: 159,
      PotPrizeAdded: 118,
      CakeRecorded: 455,
      CakeResolved: 139,
      PotConfirmed: 72,
      PotVoided: 105,
      PotContestOpened: 81,
      PotReread: 59,
      PotContestDecided: 106,
      PotTallied: 396,
      PotFinalized: 116,
      PotEntrySettled: 121,
      PotFeeCollected: 72,
      PotCreatorShareSettled: 80,
      PotPrizeSettled: 129,
      PotClosed: 112,
      PotCancelled: 75,
      LedgerRulesSet: 192,
    });
    expect(offsetOf(S.CAMPAIGN, "id")).toBe(16);
  });

  test("encodes and decodes every scalar, negative i128 included", () => {
    const values = { id: 7n, kind: 0, direction: 1, feed_id: P.BTC_USD_FEED_ID, target: -12345678901234567890n };
    const round = decode(S.OPEN_CAMPAIGN_ARGS, encode(S.OPEN_CAMPAIGN_ARGS, { ...values, deadline_at: -5n }));
    expect(round.target).toBe(-12345678901234567890n);
    expect(round.deadline_at).toBe(-5n);
    expect(round.direction).toBe(1);
    const params = decode(S.CREATION_PARAMS, encode(S.CREATION_PARAMS, DEFAULT_PARAMS));
    expect(params.min_entry_lamports).toBe(10_000_000n);
    expect(params.campaign_max_age).toBe(120);
  });

  test("prices the TP's worked example A", () => {
    // TP section 3.4.16: p = 10,927,000,000, e = -8, US$500 -> 4,575,821,360 lamports.
    expect(openingLamports(500n, 10_927_000_000n)).toBe(4_575_821_360n);
  });

  test("builds each instruction with its frozen slots and data size", async () => {
    const who = await generateKeyPairSigner();
    const init = await I.initializeConfigIx({
      authority: who,
      admin: who.address,
      feeRecipient: who.address,
      params: DEFAULT_PARAMS,
    });
    // Sprint 36's fix round: the fee recipient's own account, slot 7.
    expect([init.accounts?.length, init.data?.length]).toEqual([8, 301]);
    const tiers = await I.setTiersIx(who, { count: 1 });
    expect([tiers.accounts?.length, tiers.data?.length, tiers.data?.[0]]).toEqual([4, 50, P.IX.ADMIN_SET_TIERS]);
    const team = await I.setTeamIx(who, [who.address]);
    expect([team.accounts?.length, team.data?.length]).toEqual([4, 162]);
    const pause = await I.pauseEntriesIx(who);
    expect([pause.accounts?.length, pause.data?.length]).toEqual([4, 1]);
    const open = await I.openCampaignIx(who, {
      id: 1n,
      feedId: P.BTC_USD_FEED_ID,
      target: 1n,
      deadlineAt: 1n,
      tier: P.Tier.Loaf,
      maxLamports: 1n,
    });
    // Sprint 24: the question marker at slot 4, and `tier` (1 byte) in place of `opening_usd` (8).
    expect([open.accounts?.length, open.data?.length, open.data?.[0]]).toEqual([10, 123, P.IX.USER_OPEN_CAMPAIGN]);
    expect(open.accounts?.[5].address).toBe(P.BTC_USD_ACCOUNT);
    const joinIx = await I.joinCampaignIx(who, P.SOL_USD_ACCOUNT, P.BTC_USD_ACCOUNT, { side: 0, amount: 1n });
    // Sprint 27: the SOL/USD account at slot 7, read only; Sprint 28: the Turbo bound, 8 bytes more.
    expect([joinIx.accounts?.length, joinIx.data?.length]).toEqual([11, 30]);
    expect(joinIx.accounts?.[6].role).toBe(AccountRole.WRITABLE);
    expect(joinIx.accounts?.[7]).toEqual({ address: P.SOL_USD_ACCOUNT, role: AccountRole.READONLY });
    expect(joinIx.accounts?.[9].address).toBe(P.EVENT_AUTHORITY);
    expect(joinIx.accounts?.[10].address).toBe(P.PROGRAM_ID);
    const resolveIx = I.resolveCampaignIx(P.SOL_USD_ACCOUNT, P.BTC_USD_ACCOUNT);
    expect([resolveIx.accounts?.length, resolveIx.data?.length, resolveIx.data?.[0]]).toEqual([5, 1, 10]);
    expect(resolveIx.accounts?.[2].address).toBe(P.BTC_USD_ACCOUNT);
  });
});
