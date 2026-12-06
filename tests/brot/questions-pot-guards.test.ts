/**
 * Purpose: what keeps a pot apart and safe (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1, 7.9 and 15; I10′, I23), through
 *          the binary in LiteSVM: a house pot refuses its opener, the house opener, the team keys, the admin and its
 *          operators on both join paths; the pause walk (openings, joins and prizes stop; records, the resolution, the
 *          review, the contest and the cancel do not); and the two families (no instruction of today's family takes
 *          a `Pot`, a `PotEntry` or a pot's Cake, and no pot instruction takes a `Campaign` or an `Entry`). Needs the
 *          SBF build. Filter: `bun test tests/ -t "pot guards"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { buildPauseEntries, buildResolveCampaign, buildTeamConfirmResult } from "@brot/sdk/tx";

import { join, openedCampaign, readConfig } from "./flows";
import type { BrotErrorName } from "./errors";
import * as I from "./instructions";
import { version } from "./p1-support";
import * as P from "./program";
import { cakeRecordIx, cakeReleaseIx, cakeResolveIx, openCake } from "./questions-cake-flow";
import { Format, Source } from "./questions-cake-kit";
import {
  entryOf,
  joinPot,
  potAddPrizeIx,
  potCancelIx,
  potConfirmIx,
  potContestIx,
  potDecideIx,
  potJoinIx,
  potRereadIx,
  potVoidIx,
  potVoucherJoinIx,
  recordAll,
  resolvePot,
} from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot, type PotAt } from "./questions-pot-kit";
import { expectError, expectOk, fundedWallet, now, send, setTime, type Sent } from "./setup";
import type { UsdcWorld } from "./usdc-support";
import { load } from "./vouchers";

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [63_000n * E8, 110n * E8, 2_940n * E8];

/** Both join paths by `who` on the pot: the user join, then a voucher's. */
async function bothJoins(w: UsdcWorld, who: KeyPairSigner, o: PotAt): Promise<Sent[]> {
  const sent = [await joinPot(w, who, o, 0, P.SOL)];
  expectOk(await load(w, w.voucherAuthority, who.address, P.SOL));
  sent.push(await send(w, [await potVoucherJoinIx(w, who, o, 1, w.voucherAuthority.address)]));
  return sent;
}

describe("pot guards", () => {
  test("a house pot refuses its opener, the house opener, a team key, the admin and its operators on both join paths", async () => {
    const w = await potWorld();
    const [op1, op2] = [await fundedWallet(w), await fundedWallet(w)];
    // Opened by a team key, so the pot's own opener and the config's house opener are two wallets.
    const o = await openPot(w, ask(w, { operators: [op1.address, op2.address] }), "house", { opener: w.team });
    expectOk(o.sent);
    expect(readPot(w, o.pot).creator).toBe(w.team.address);
    for (const who of [op1, op2, w.opener, w.team, w.admin]) {
      for (const sent of await bothJoins(w, who, o)) expectError(sent, "OperatorCannotJoin");
    }
    for (const sent of await bothJoins(w, await fundedWallet(w), o)) expectOk(sent);
    // The house's pot with no operator named refuses the house's keys all the same.
    const plain = await openPot(w, ask(w, { orderDesc: 1 }), "house");
    expectOk(plain.sent);
    for (const who of [w.opener, w.team, w.admin])
      expectError(await joinPot(w, who, plain, 0, P.SOL), "OperatorCannotJoin");
    expectOk(await joinPot(w, op1, plain, 0, P.SOL));
  });

  test("a wallet's pot has no demonstration rule: a role key is refused by rule 3 (Sprint 57) on both join paths, the creator joins", async () => {
    const w = await potWorld();
    const o = await openPot(w, ask(w));
    expectOk(o.sent);
    // Before Sprint 57 a team key, the admin and the house opener joined a wallet's pot; rule 3 now refuses each, with its own error.
    const keys: [KeyPairSigner, BrotErrorName][] = [
      [w.opener, "HouseOpenerCannotJoin"],
      [w.team, "TeamKeyCannotJoin"],
      [w.admin, "AdminCannotJoin"],
    ];
    for (const [who, error] of keys) for (const sent of await bothJoins(w, who, o)) expectError(sent, error);
    for (const sent of await bothJoins(w, w.creator, o)) expectOk(sent);
  });

  test("the pause walk: openings, joins and prizes stop; records, the review, the contest and the cancel do not", async () => {
    const w = await potWorld();
    const [a, b, c] = [
      await openPot(w, ask(w)),
      await openPot(w, ask(w, { orderDesc: 1 })),
      await openPot(w, ask(w, { usdc: true })),
    ];
    for (const o of [a, b, c]) expectOk(o.sent);
    const baker = await fundedWallet(w);
    expectOk(await joinPot(w, baker, a, 0, P.SOL));
    expectOk(await load(w, w.voucherAuthority, baker.address, P.SOL));
    expectOk(await send(w, [await buildPauseEntries({ teamMember: w.team })]));
    expect((await readConfig(w)).operating_level).toBe(P.OperatingLevel.EntriesHalted);

    // New money stops, each with the pause's own error.
    const later = ask(w, { deadlineAt: ask(w).deadlineAt + 300n });
    expectError((await openPot(w, later)).sent, "OpenWhilePaused");
    expectError((await openPot(w, later, "credit")).sent, "OpenWhilePaused");
    expectError((await openPot(w, later, "house")).sent, "OpenWhilePaused");
    expectError(await joinPot(w, baker, a, 0, P.SOL), "JoinWhilePaused");
    expectError(await send(w, [await potVoucherJoinIx(w, baker, a, 1, w.voucherAuthority.address)]), "JoinWhilePaused");
    expectError(await send(w, [await potAddPrizeIx(w, await fundedWallet(w, 1_000n), a, 500n)]), "JoinWhilePaused");

    // The cancel, the records, the resolution, the review and both contest stages never read the pause.
    expectOk(await send(w, [await potCancelIx(w.creator, c.pot)]));
    setTime(w.client, now(w.client) + 200n);
    expectOk((await recordAll(w, b, 0, FROM, 90n)).sent);
    expectOk(await send(w, [cakeResolveIx(b.cake, b.pot)]));
    expectOk(await send(w, [await potVoidIx(w.team, b.pot, P.VoidReason.TeamHouseFailure)]));
    const proofs = await resolvePot(w, a, FROM, TO);
    expectOk(await send(w, [await potContestIx(w.team, a.pot, 1)]));
    expectOk(await send(w, [await potRereadIx(a, proofs.slice(0, 1))]));
    expectOk(await send(w, [await potContestIx(w.team, a.pot, 2)]));
    expectOk(await send(w, [await potDecideIx(w.admin, a.pot, P.ContestDecision.Confirm)]));
    const d = await potWorld();
    const o = await openPot(d, ask(d));
    expectOk(o.sent);
    await resolvePot(d, o, FROM, TO);
    expectOk(await send(d, [await buildPauseEntries({ teamMember: d.team })]));
    expectOk(await send(d, [await potConfirmIx(d.team, o.pot)]));
  });

  test("I23: today's instructions take no pot, entry of a pot or pot's Cake, and the pot's take no campaign", async () => {
    const w = await potWorld({ formats: 7 });
    const o = await openPot(w, ask(w));
    expectOk(o.sent);
    const baker = await fundedWallet(w);
    expectOk(await joinPot(w, baker, o, 0, P.SOL));
    const mine = await entryOf(w, o.pot, baker.address, 0);
    const campaign = (await openedCampaign(w, w.creator, { expectedParamsVersion: await version(w) })).campaign;
    expectOk(await join(w, baker, campaign, { side: P.Side.Yes, amount: P.SOL }));
    const entry = await P.entryPda(campaign, baker.address);

    // A `Pot` where a `Campaign` is read, a `PotEntry` where an `Entry` is.
    const asCampaign = await I.joinCampaignIx(baker, o.pot, P.BTC_USD_ACCOUNT, { side: P.Side.Yes, amount: P.SOL });
    expectError(await send(w, [asCampaign]), "WrongLength");
    expectError(await send(w, [await buildTeamConfirmResult({ teamMember: w.team, campaign: o.pot })]), "WrongLength");
    expectError(await send(w, [buildResolveCampaign({ campaign: o.pot, metricAccount: o.cake })]), "WrongLength");
    const again = await I.joinCampaignIx(baker, campaign, P.BTC_USD_ACCOUNT, { side: P.Side.Yes, amount: P.SOL });
    expectError(await send(w, [I.withSlot(again, 4, { address: mine.entry })]), "WrongTag");
    // A `Campaign` where a `Pot` is read, an `Entry` where a `PotEntry` is.
    const at: PotAt = { ...o, pot: campaign as Address };
    expectError(await send(w, [await potConfirmIx(w.team, campaign)]), "WrongLength");
    expectError(await send(w, [await potCancelIx(w.creator, campaign)]), "WrongLength");
    expectError(await send(w, [await potRereadIx(at, [])]), "WrongLength");
    expectError(await send(w, [await potJoinIx(w, baker, at, 0, P.SOL, { usdc: false })]), "WrongLength");
    expectError(await joinPot(w, baker, o, 1, P.SOL, { entry }), "WrongTag");
    // A pot's Cake is no kind 19 Cake: no campaign attaches it, nobody releases it, and a kind 19 Cake's records do
    // not take a pot as their owner.
    expectError(await send(w, [cakeReleaseIx(o.cake, o.pot, w.creator.address)]), "CakeMismatch");
    const duel = {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" as const },
        { source: Source.PythPrice, group: 1, feed: "ETH" as const },
      ],
      deadlineAt: ask(w).deadlineAt,
    };
    const k19 = await openCake(w, duel);
    expectOk(k19.sent);
    expectError(await send(w, [cakeRecordIx(k19.cake, o.pot, 0, 0b11, [])]), "PdaMismatch");
    expectError(await send(w, [cakeResolveIx(o.cake, k19.campaign)]), "PdaMismatch");
    setTime(w.client, ask(w).deadlineAt);
    expect(readPot(w, o.pot).tag).toBe(15);
  });
});
