/**
 * Purpose: I10′ with every instruction (G-10 of the audit package; the test Sprint 16 names): with entries paused, the
 *          program refuses exactly the instructions that bring new money, the three openings (`OpenWhilePaused`:
 *          `user_open_campaign`, and since Sprint 25 `user_open_with_credit` and `house_open_campaign`), every join
 *          (`user_join_campaign`, `sponsor_join_campaign`, since Sprint 27 a seeder's and a voucher's) and since Sprint
 *          26 an added prize (`JoinWhilePaused`). The credits' grant and close run. Every other instruction of the IDL
 *          runs under the pause, through a real life cycle (a NO split to its close, a stale feed voided by the team, a
 *          NO confirmed, a NO contested to the admin), or refuses for a reason of its own (the config exists; the pause
 *          is on already), never the pause's. The payouts move their lamports. The list is the IDL's: an instruction
 *          added later fails this test until it is walked here.
 * Version: 0.0.6 (Sprint 26: an added prize refused, its settlement runs; 0.0.5, Sprint 27: the seeder's and the
 *          voucher's joins refused, the voucher's load and reclaim run; 0.0.4, Sprint 24: the creator's cancel, under
 *          the pause; 0.0.3, Sprint 23's scaffold: the stubs, refused with InstructionNotBuilt whatever the pause; F7:
 *          a team key's free opening; the static check is prefreeze-pause-static.test.ts)
 * Sprint:  16 (lane L16P, the pre-freeze hardening and its review). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";

import type { Address, Instruction, KeyPairSigner } from "@solana/kit";

import { BROT_MARKETS_IDL, ContestDecision, ContestStage, VoidReason } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { BrotError } from "./errors";
import * as F from "./flows";
import { closeCreditsIx, grantIx, tryCreditOpen, tryHouseOpen } from "./free-openings";
import { refreshBase, refreshSol, setBtc } from "./invariant-harness";
import * as P from "./program";
import { writeEscrow } from "./escrow-kit";
import { ataOf, createMint, setTokenAccount } from "./usdc-kit";
import { storedQuestion } from "./question";
import { sealedEntry } from "./sealed-support";
import { addPrize, settlePrizeIx } from "./prizes";
import { BUILT_47, BUILT_49, BUILT_50, BUILT_52, BUILT_55, SCAFFOLD, STUBS, stubIx } from "./stubs-v5";
import { defaultFormats } from "./formats-kit";
import { setFormatsIx } from "./instructions";
import { reclaimIx, seed, spend } from "./vouchers";
import { fornadaBeforePause, fornadaUnderPause } from "./prefreeze-pause-fornada";
import { poolBeforePause, poolUnderPause } from "./prefreeze-pause-pool";
import { balance, createWorld, expectOk, fundedWallet, send, setTime, type Sent } from "./setup";

/** The pause refuses exactly these, each with its own error (Sprint 25: the credit and the house openings too, I10′). */
const NEW_MONEY: Record<string, string> = {
  // Sprint 47: a Cake's creation is the first half of a kind 19 opening.
  CakeCreate: "OpenWhilePaused",
  // Sprint 49: a pot's two openings are openings; its joins and its prize are walked on a real pot in
  // questions-pot-guards.test.ts (here the scaffold's pot does not exist, so they refuse its load).
  PotOpen: "OpenWhilePaused",
  HousePotOpen: "OpenWhilePaused",
  UserOpenCampaign: "OpenWhilePaused",
  UserJoinCampaign: "JoinWhilePaused",
  SponsorJoinCampaign: "JoinWhilePaused",
  UserOpenWithCredit: "OpenWhilePaused",
  HouseOpenCampaign: "OpenWhilePaused",
  // Sprint 27: a seeder's entry and a voucher's spend are joins.
  SeederJoinCampaign: "JoinWhilePaused",
  UserJoinWithVoucher: "JoinWhilePaused",
  // Sprint 26: an added prize is new money too (I10′); its settlement never stops.
  SponsorAddPrize: "JoinWhilePaused",
  // Sprint 30: a Fornada's ticket, and a new Fornada; its settlement, payouts and close never stop.
  FornadaCreate: "FornadaWhilePaused",
  FornadaBuyTicket: "FornadaWhilePaused",
};
/** Refused under the pause for a reason of their own: the config exists already; the pause is on already. */
const OWN_REASON: Record<string, string> = {
  // Sprint 47: never paused; the scaffold's Cake does not exist, so each refuses its load.
  CakeRecord: "WrongOwner",
  CakeResolve: "WrongOwner",
  CakeRelease: "WrongOwner",
  // Sprint 49: the pot's joins, prize, review, contest and cancel, on the scaffold's pot, which does not exist:
  // the load refuses, as it does under no pause. Never paused (the cancel and the review) or paused (the joins and
  // the prize) on a real pot: questions-pot-guards.test.ts.
  PotJoin: "WrongOwner",
  PotVoucherJoin: "WrongOwner",
  PotAddPrize: "WrongOwner",
  TeamPotConfirm: "WrongOwner",
  // The scaffold's zero arguments are refused first: a reason no team key may choose, a contest act of 0.
  TeamPotVoid: "VoidReasonNotForTeam",
  TeamPotOpenContest: "BadInstructionData",
  PotReread: "WrongOwner",
  AdminPotDecide: "WrongOwner",
  PotCreatorCancel: "WrongOwner",
  // Sprint 50: never paused; the scaffold's pot does not exist, so the pot's load refuses first, and the tally's join
  // slots, the entry's and the fee vault's checks come before it where a slot is the program's.
  PotTally: "JoinAccountsMismatch",
  // Sprint 52: the recount loads the pot first (the scaffold's does not exist), never paused.
  PotGuessRecount: "WrongOwner",
  // Sprint 55: the post is never paused; on the scaffold's Cake, which does not exist, its load refuses (after the poster's check).
  LedgerPost: "WrongOwner",
  PotFinalize: "WrongOwner",
  PotSettleEntry: "AlreadySettled",
  PotCollectFee: "WrongOwner",
  PotSettleCreatorShare: "WrongOwner",
  PotSettlePrize: "WrongOwner",
  PotSettleSponsorPrize: "WrongOwner",
  PotClose: "AlreadyClosed",
  AdminInitializeConfig: "AlreadyInitialized",
  TeamPauseEntries: "AlreadyPaused",
};
const NOTE = new Uint8Array(32).fill(16);

/** "ok", or the program's error name (the runtime's text for any other failure). */
const outcome = (sent: Sent) =>
  sent.ok ? "ok" : (Object.entries(BrotError).find(([, code]) => code === sent.code)?.[0] ?? sent.error);

describe("paused campaign refuses new money, never payouts", () => {
  test("paused campaign refuses new money, never payouts: every instruction of the IDL under the pause", async () => {
    const w = await createWorld();
    const { admin, feeRecipient } = await F.initConfig(w);
    const team = await F.setTeam(w, admin, 2);
    const creator = await fundedWallet(w, 1_000n);
    const [ana, bia, sponsor, referee] = [
      await fundedWallet(w, 100n),
      await fundedWallet(w, 100n),
      await fundedWallet(w, 1_000n),
      await fundedWallet(w, 1n),
    ];
    refreshBase(w);
    refreshSol(w);
    // Five paid price campaigns with the same deadline: `a` splits a NO to its close, `b` goes stale and the team
    // records the cause, `c` is contested up to the admin, `d` is confirmed, `e` is cancelled by its creator.
    const [a, b, c, d, e] = [
      (await F.openedCampaign(w, creator)).campaign,
      (await F.openedCampaign(w, creator)).campaign,
      (await F.openedCampaign(w, creator)).campaign,
      (await F.openedCampaign(w, creator)).campaign,
      (await F.openedCampaign(w, creator)).campaign,
    ];
    const bakers = new Map<Address, KeyPairSigner[]>([
      [a, [ana, bia, sponsor]],
      [b, [bia]],
      [c, [ana, bia]],
      [d, [ana]],
    ]);
    for (const [campaign, list] of bakers) {
      for (const baker of list.filter((x) => x !== sponsor)) {
        const side = baker === ana ? P.Side.Yes : P.Side.No;
        expectOk(await F.join(w, baker, campaign, { side, amount: P.SOL }));
      }
    }
    expectOk(await sealedEntry(w, sponsor, a, { side: P.Side.Yes }));
    // Sprint 26: a third party's prize on `a` before the pause, settled after it.
    const patron = await fundedWallet(w, 1_000n);
    expectOk(await addPrize(w, patron, a, 500n));
    // Sprint 30: a Fornada with a ticket before the pause, settled, paid and closed under it.
    const fornada = await fornadaBeforePause(w, admin, team[0], ana);
    // Sprint 43: a pool-price campaign before the pause; its window tracked and another closed under it.
    const pooled = await poolBeforePause(w, admin, creator);
    expectOk(await send(w, [await B.buildPauseEntries({ teamMember: team[0] })]));

    // Each instruction's outcome under the pause; a name sent more than once keeps its first refusal.
    const ran = new Map<string, Sent>();
    const keep = (name: string, sent: Sent) => {
      if (ran.get(name)?.ok !== false) ran.set(name, sent);
      return sent;
    };
    const run = async (name: string, ...ixs: Instruction[]) => keep(name, await send(w, ixs));

    // New money stops: an opening, a join, a sealed entry.
    keep("UserOpenCampaign", (await F.openPriceCampaign(w, creator)).sent);
    // Sprint 25: a grant of credits takes no money in, so the pause never stops it; the credit opening it allows and a
    // team key's house opening are refused the same way as a paid one: the pause stops openings whoever pays (F7, I10′).
    await run("CreditsSet", await grantIx(admin, referee.address));
    keep("UserOpenWithCredit", (await tryCreditOpen(w, referee)).sent);
    keep("HouseOpenCampaign", (await tryHouseOpen(w, team[0])).sent);
    // The record emptied, then closed: its rent back to the admin, who paid it; neither reads the pause.
    await run("CreditsSet", await grantIx(admin, referee.address, { loaf: 0, batch: 0, expectedRevision: 1 }));
    await run("CreditsClose", await closeCreditsIx(admin, referee.address, admin.address));
    keep("UserJoinCampaign", await F.join(w, ana, a, { side: P.Side.Yes, amount: P.SOL, expectedEntryTotal: P.SOL }));
    keep("SponsorJoinCampaign", await sealedEntry(w, sponsor, a, { side: P.Side.Yes }));
    // Sprint 27: a voucher's load takes no money into a campaign, so the pause never stops it (valid a day, so it has
    // expired, and is reclaimed, after the settlement below); its spend and a seeder's entry are refused as joins.
    const day = { ...F.sdkSections().limits, voucherValiditySecs: 86_400 };
    await run("AdminSetLimits", await B.buildSetLimits({ admin, limits: day, fornada: F.sdkFornada() }));
    await run(
      "VoucherLoad",
      await B.buildVoucherLoad({ loader: admin, baker: ana.address, lamports: P.SOL, nonce: 0n }),
    );
    keep("UserJoinWithVoucher", await spend(w, ana, a));
    keep("SeederJoinCampaign", await seed(w, bia, a, 500n));
    keep("SponsorAddPrize", await addPrize(w, await fundedWallet(w, 1_000n), a, 500n));
    // Nothing else: a referral link, the team and the creation rules, a second pause, a second config.
    await run("UserLinkReferrer", await B.buildUserLinkReferrer({ referee, referrer: ana.address }));
    await run("AdminSetTeam", await B.buildSetTeam({ cluster: "devnet", admin, team: team.map((t) => t.address) }));
    const params = F.sdkParams(F.DEFAULT_PARAMS);
    await run("AdminSetCreationParams", await B.buildSetCreationParams({ admin, params }));
    await run("TeamPauseEntries", await B.buildPauseEntries({ teamMember: team[1] }));
    const authority = w.upgradeAuthority;
    const again = { authority, admin: admin.address, feeRecipient: feeRecipient.address, params, ...F.sdkSections() };
    await run("AdminInitializeConfig", await B.buildInitializeConfig(again));
    // Sprint 23: the six v2 section setters move no money, so the pause never stops them.
    const sections = F.sdkSections();
    await run("AdminSetTiers", await B.buildSetTiers({ admin, tiers: sections.tiers }));
    await run("AdminSetSchedule", await B.buildSetSchedule({ admin, schedule: sections.schedule }));
    await run("AdminSetLimits", await B.buildSetLimits({ admin, limits: sections.limits, fornada: F.sdkFornada() }));
    // Three keys apart: a key in two roles is refused (RoleOverlap, 2026-10-26).
    const roles = {
      creditsAuthority: referee.address,
      houseOpener: (await fundedWallet(w, 1n)).address,
      voucherAuthority: (await fundedWallet(w, 1n)).address,
    };
    await run("AdminSetRoles", await B.buildSetRoles({ cluster: "devnet", admin, roles }));
    await run("AdminSetSwitches", await B.buildSetSwitches({ admin, switches: sections.switches }));
    await run("AdminSetKindParams", await B.buildSetKindParams({ admin, kindParams: { slots: Array(8).fill(0n) } }));
    // Sprint 44: the formats section's setter moves no money, so the pause never stops it (the kit builds it).
    await run("AdminSetFormats", await setFormatsIx(admin, defaultFormats()));
    // Sprint 29: the USDC mint, set once; a config change moves no money, so the pause never stops it.
    const mint = await createMint(w.client);
    await run("AdminSetUsdc", await B.buildSetUsdc({ admin, mint }));
    // Sprint 29b: an escrow paid out to its recipient's ATA moves no money in, so the pause never stops it.
    await writeEscrow(w.client, e, ana.address, mint, 7n);
    setTokenAccount(w.client, await ataOf(ana.address, mint), mint, ana.address, 0n);
    await run("EscrowRelease", await B.buildEscrowRelease({ source: e, recipient: ana.address, mint }));
    // Sprint 24: the creator's cancel takes no money in, so the pause never stops it.
    await run("CreatorCancelCampaign", await B.buildCreatorCancelCampaign({ canceller: creator, campaign: e }));
    // Sprint 23's scaffold: each stub refuses every call, under the pause too, with its own error until its sprint.
    for (const s of STUBS) await run(s.name, await stubIx(s, referee));
    // Sprint 47: the Cake's four, on the scaffold's accounts: its creation is an opening's (OpenWhilePaused); a record,
    // a resolution and a release never stop, and refuse the scaffold's missing Cake on their own (WrongOwner).
    for (const s of SCAFFOLD.filter((x) => BUILT_47.includes(x.name))) await run(s.name, await stubIx(s, referee));
    // Sprint 49: the pot's eleven, on the scaffold's accounts, each signed by the key its instruction asks (the house
    // opening and the team's acts by a team key, the decision by the admin).
    const signs = (name: string) =>
      name === "AdminPotDecide" ? admin : /^(HousePot|TeamPot)/.test(name) ? team[0] : referee;
    for (const s of SCAFFOLD.filter((x) => BUILT_49.includes(x.name)))
      await run(s.name, await stubIx(s, signs(s.name)));
    // Sprint 50: the pot's tally, snapshot, payments and close, on the scaffold's accounts: tally and settlement are never
    // paused (I10′), so each refuses the scaffold's missing pot on its own load, with the pause on.
    for (const s of SCAFFOLD.filter((x) => BUILT_50.includes(x.name))) await run(s.name, await stubIx(s, referee));
    // Sprint 52: the guess pot's recount, never paused: the scaffold's pot does not exist, so its load refuses.
    for (const s of SCAFFOLD.filter((x) => BUILT_52.includes(x.name))) await run(s.name, await stubIx(s, referee));
    // Sprint 55: R3's two, on the scaffold's accounts: the post is never paused and refuses the missing LedgerRules at its load (it runs first, 62 before
    // 79), the admin's setter is a config change and creates it.
    for (const s of SCAFFOLD.filter((x) => BUILT_55.includes(x.name)))
      await run(s.name, await stubIx(s, s.name === "AdminSetLedger" ? admin : referee));
    await fornadaUnderPause(w, admin, fornada, keep);
    await poolUnderPause(w, run, pooled, referee);

    // Resolution after the deadline: `b` reads a feed gone stale before it (an automatic void), the rest a NO.
    const deadline = F.readCampaign(w, a).deadline_at as bigint;
    setTime(w.client, deadline + 61n);
    const metricAccount = P.BTC_USD_ACCOUNT;
    setBtc(w, F.BTC_PRICE, deadline - P.STALE_FEED_MIN_SECONDS - 1n);
    await run("ResolveCampaign", B.buildResolveCampaign({ campaign: b, metricAccount }));
    setBtc(w, F.BTC_PRICE, deadline + 30n);
    for (const campaign of [a, c, d]) await run("ResolveCampaign", B.buildResolveCampaign({ campaign, metricAccount }));
    for (const [campaign, list] of bakers) {
      for (const baker of list) {
        const to = Number((await F.readEntry(w, campaign, baker.address)).join_count);
        await run("TallyLateJoins", await B.buildTallyLateJoins({ campaign, baker: baker.address, from: 0, to }));
      }
    }

    // The window's acts: the team records the stale feed's cause, confirms `d` and contests `c`; a newer price makes
    // the re-read differ, which sends the contest to the admin, who confirms the stored NO.
    const reason = VoidReason.TeamOutsideCause;
    await run(
      "TeamVoidCampaign",
      await B.buildTeamVoidCampaign({ teamMember: team[0], campaign: b, reason, noteHash: NOTE }),
    );
    await run("TeamConfirmResult", await B.buildTeamConfirmResult({ teamMember: team[1], campaign: d }));
    const stage = ContestStage.Stage1;
    await run("TeamOpenContest", await B.buildTeamOpenContest({ teamMember: team[0], campaign: c, stage }));
    setBtc(w, F.BTC_PRICE + 1n, deadline + 50n);
    await run("RereadCampaign", await B.buildRereadCampaign({ campaign: c, metricAccount }));
    const decision = ContestDecision.Confirm;
    await run("AdminDecideContest", await B.buildAdminDecideContest({ admin, campaign: c, decision, noteHash: NOTE }));

    // `a` after its window: the snapshot, every payout, the held fee, Brot's fee, the prize's flag, the close, the sweep.
    setTime(w.client, (F.readCampaign(w, a).review_ends_at as bigint) + 1n);
    await run("FinalizeCampaign", await B.buildFinalizeCampaign({ campaign: a }));
    const [biaBefore, creatorBefore, feesBefore] = [bia, creator, feeRecipient].map((x) => balance(w, x.address));
    for (const baker of bakers.get(a)!) {
      await run("SettleEntry", await B.buildSettleEntry({ campaign: a, baker: baker.address }));
    }
    await run("SettleSealedFee", await B.buildSettleSealedFee({ campaign: a, sponsor: sponsor.address }));
    await run("SettleCreatorShare", await B.buildSettleCreatorShare({ campaign: a, creator: creator.address }));
    await run("CollectFee", await B.buildCollectFee({ campaign: a }));
    await run("SettlePrize", await B.buildSettlePrize({ campaign: a, recipient: creator.address }));
    await run("SettleSponsorPrize", await settlePrizeIx(a, patron.address));
    const question = storedQuestion(w, a);
    await run("CloseCampaign", await B.buildCloseCampaign({ campaign: a, rentPayer: creator.address, question }));
    await run("SweepFees", await B.buildSweepFees({ feeRecipient: feeRecipient.address }));
    await run("VoucherReclaim", await reclaimIx(ana.address, admin.address));
    // Bia's NO won the split: more than her 1 SOL back; the creator's share and the rents, Brot's fees, all paid.
    expect(balance(w, bia.address) - biaBefore).toBeGreaterThan(P.SOL);
    expect(balance(w, creator.address)).toBeGreaterThan(creatorBefore);
    expect(balance(w, feeRecipient.address)).toBeGreaterThan(feesBefore);

    // The admin's own acts, the handover last; the pause holds until the new admin ends it.
    const [newAdmin, newRecipient] = [await fundedWallet(w), await fundedWallet(w, 1n)];
    await run("AdminSetFeeRecipient", await B.buildSetFeeRecipient({ admin, feeRecipient: newRecipient.address }));
    await run(
      "AdminTransferAdmin",
      await B.buildTransferAdmin({ cluster: "devnet", admin, newAdmin: newAdmin.address }),
    );
    await run("AdminAcceptAdmin", await B.buildAcceptAdmin({ cluster: "devnet", newAdmin }));
    expect((await F.readConfig(w)).operating_level).toBe(P.OperatingLevel.EntriesHalted);
    await run("AdminResumeEntries", await B.buildResumeEntries({ admin: newAdmin }));

    const names = BROT_MARKETS_IDL.instructions.map((ix) => ix.name);
    // Sprint 44: 53 to 79, the question expansion's, in the devnet build's IDL.
    expect(names.length).toBe(80);
    const stubs = Object.fromEntries(STUBS.map((s) => [s.name, "InstructionNotBuilt"]));
    const want = Object.fromEntries(names.map((n) => [n, NEW_MONEY[n] ?? OWN_REASON[n] ?? stubs[n] ?? "ok"]));
    const got = Object.fromEntries(names.map((n) => [n, ran.has(n) ? outcome(ran.get(n)!) : "not run"]));
    expect(got).toEqual(want);
  });
});
