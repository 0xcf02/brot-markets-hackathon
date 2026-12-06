/**
 * Purpose: house demonstrations of kinds 9 to 18 (QUESTION-FORMATS-SPEC sections 5.3 and 7.9, rule 4; Sprint 53): a campaign
 *          the house opened refuses on each of the four join paths (`user_join_campaign`, `user_join_with_voucher`,
 *          `seeder_join_campaign`, `sponsor_join_campaign`) the house opener, the team keys, the admin and the two operator
 *          keys `house_open_campaign` copied into the campaign's reserve (`OperatorCannotJoin`); any other wallet joins; a
 *          campaign a wallet opened refuses none of them (a demonstration's non-role operator joins it; since Sprint 57 rule 3 refuses the
 *          team and the house opener there, a separate rule with its own errors). The keys ride an optional 64-byte trailer of the instruction's data:
 *          what it stores (offsets 766 to 829, byte 765 untouched, written once) and what it refuses. Kinds 11 to 14 run on
 *          the pools of ./questions-pools-kit.ts (kind 12 returned in Sprint 54); what the rule changed for Sprint 46's
 *          kinds 9 and 10 is ./questions-pools-behaviour.test.ts's. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "house demonstration of kinds"`.
 * Version: 0.3.1 (Sprint 57's fix round: the paid-campaign case restored with a non-role operator; 0.3.0, Sprint 54: kind 12 listed again; 0.2.0, Sprint 53's fix round: no kind 12, kind 14's deadline, "once" asserted, the joins in ./questions-pools-joins.ts)
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, type Address } from "@solana/kit";

import { join, readCampaign } from "./flows";
import * as P from "./program";
import { DAMM_POOL, OPEN_KINDS, poolsWorld, REAL, windowDeadline, type PoolsWorld } from "./questions-pools-kit";
import { fourJoins } from "./questions-pools-joins";
import { openedPool, openingOf, openPool } from "./questions-pools-open";
import { accountData, expectError, expectOk, fundedWallet, now, send, type Sent } from "./setup";

const WEEK = 7n * P.DAY;
const K = P.ReaderKind;
const targets: Record<number, bigint> = {
  [K.DammV2FeesAtLeast]: REAL.dammProtocolA + 17n * P.SOL,
  [K.AmmLockedLpAtLeast]: REAL.ammLocked + 10n ** 16n,
  [K.ClmmFeesAtLeast]: REAL.clmmFees0 + 300n * P.SOL,
  [K.DbcGraduatedWithin]: 3n * P.DAY,
  [K.PepperGraduated]: REAL.pepperSeed,
  [K.KaminoVaultFeesAtLeast]: REAL.vaultFees + 17n * P.SOL,
  [K.HubBurnedAtLeast]: REAL.hubBurned + 10n ** 13n,
};
const key = (a: Address) => getAddressEncoder().encode(a) as Uint8Array;
/** A week out, and for kind 14 the window's end on the grid. */
const deadlineOf = (w: PoolsWorld, kind: number) =>
  kind === K.DbcGraduatedWithin ? windowDeadline(w, targets[kind]!) : now(w.client) + WEEK;

describe("house demonstration of kinds 11 to 15, 17 and 18", () => {
  for (const kind of OPEN_KINDS) {
    test(`kind ${kind}: its operators, the house opener, a team key and the admin cannot join it, on any of the four paths`, async () => {
      const w = await poolsWorld();
      const [op1, op2] = [await fundedWallet(w), await fundedWallet(w)];
      const o = await openedPool(w, {
        kind,
        target: targets[kind]!,
        deadlineAt: deadlineOf(w, kind),
        operators: [op1.address, op2.address],
      });
      for (const who of [op1, op2, w.opener, w.team, w.admin])
        for (const sent of await fourJoins(w, who, o.campaign)) expectError(sent, "OperatorCannotJoin");
      const anyone = await fundedWallet(w);
      expectOk(await join(w, anyone, o.campaign, { side: P.Side.No, amount: P.SOL }));
    });
  }

  test("the two keys are stored at offsets 766 to 829 once, byte 765 is untouched, and nothing later rewrites them", async () => {
    const w = await poolsWorld();
    const [op1, op2, op3] = [await fundedWallet(w), await fundedWallet(w), await fundedWallet(w)];
    const kind = K.DammV2FeesAtLeast;
    const deadlineAt = deadlineOf(w, kind);
    const ask = { kind, target: targets[kind]!, deadlineAt };
    const named = await openedPool(w, { ...ask, operators: [op1.address, op2.address] });
    const keysOf = (campaign: Address) => accountData(w, campaign).slice(766, 830);
    const written = [...key(op1.address), ...key(op2.address)];
    const before = accountData(w, named.campaign);
    expect([...keysOf(named.campaign)]).toEqual(written);
    expect(before[765]).toBe(0);
    expect(before.slice(830).every((b) => b === 0)).toBe(true);
    // Once: the same question opened a second time by the house, with other keys, is refused and leaves the first's alone ...
    expectError((await openPool(w, { ...ask, operators: [op3.address] })).sent, "DuplicateQuestion");
    expect([...keysOf(named.campaign)]).toEqual(written);
    // ... and a baker's join, which rewrites the campaign's counters, leaves the keys and byte 765 as they were.
    expectOk(await join(w, await fundedWallet(w), named.campaign, { side: P.Side.Yes, amount: P.SOL }));
    expect([...keysOf(named.campaign)]).toEqual(written);
    expect(accountData(w, named.campaign)[765]).toBe(0);
    expect(readCampaign(w, named.campaign).origin).toBe(P.Origin.House);
    // One key only: the second slot stays zero; a trailer of two zero keys and no trailer at all leave the reserve zero.
    const one = await openedPool(w, { ...ask, target: ask.target + 1n, operators: [op1.address] });
    expect([...keysOf(one.campaign).slice(0, 32)]).toEqual([...key(op1.address)]);
    expect(
      keysOf(one.campaign)
        .slice(32)
        .every((b) => b === 0),
    ).toBe(true);
    const empty: [bigint, Address[] | undefined][] = [
      [2n, []],
      [3n, undefined],
    ];
    for (const [extra, operators] of empty) {
      const none = await openedPool(w, { ...ask, target: ask.target + extra, operators });
      expect(
        accountData(w, none.campaign)
          .slice(765, 830)
          .every((b) => b === 0),
      ).toBe(true);
    }
  });

  test("a house campaign with no operator is still a demonstration: the house, the team and the admin cannot join it", async () => {
    const w = await poolsWorld();
    const o = await openedPool(w, {
      kind: K.ClmmFeesAtLeast,
      target: targets[K.ClmmFeesAtLeast]!,
      deadlineAt: deadlineOf(w, K.ClmmFeesAtLeast),
    });
    for (const who of [w.opener, w.team, w.admin])
      for (const sent of await fourJoins(w, who, o.campaign)) expectError(sent, "OperatorCannotJoin");
    expectOk(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.Yes, amount: P.SOL }));
  });

  test("a campaign a wallet opened has no demonstration rule: a demonstration's non-role operator joins it, and rule 3 (Sprint 57) refuses the team and the house opener on its own", async () => {
    const w = await poolsWorld();
    const kind = K.DammV2FeesAtLeast;
    // The operator holds NO role: it is not the admin, a team key or a role key, so only the demonstration rule ever named it.
    const op1 = await fundedWallet(w);
    const demo = await openedPool(w, {
      kind,
      target: targets[kind]!,
      deadlineAt: deadlineOf(w, kind),
      operators: [op1.address],
    });
    expectError(await join(w, op1, demo.campaign, { side: P.Side.Yes, amount: P.SOL }), "OperatorCannotJoin");
    const o = await openedPool(w, {
      kind,
      target: targets[kind]! + 1n,
      deadlineAt: deadlineOf(w, kind),
      path: "paid",
    });
    // The case this test was written for (Sprint 53): the demonstration stops at the house's campaigns, so the same operator joins a wallet's.
    expectOk(await join(w, op1, o.campaign, { side: P.Side.Yes, amount: P.SOL }));
    // Rule 3 (Sprint 57) is the other rule, on its own: the keys the demonstration used to leave alone are refused with their own errors.
    expectError(await join(w, w.team, o.campaign, { side: P.Side.Yes, amount: P.SOL }), "TeamKeyCannotJoin");
    expectError(await join(w, w.opener, o.campaign, { side: P.Side.No, amount: P.SOL }), "HouseOpenerCannotJoin");
  });
});

describe("house demonstration of kinds 9 to 18, the trailer", () => {
  test("a trailer rides only a kind 9 to 18, and only whole: any other length or kind is BadInstructionData", async () => {
    const w = await poolsWorld();
    const op = await fundedWallet(w);
    const ask = {
      kind: K.DammV2FeesAtLeast,
      target: targets[K.DammV2FeesAtLeast]!,
      deadlineAt: deadlineOf(w, K.DammV2FeesAtLeast),
    };
    // Kind 1 (SupplyAtMost) takes no operator: two zero keys after its arguments are refused all the same.
    const supply = await openPool(w, { ...ask, kind: K.SupplyAtMost, metric: DAMM_POOL, operators: [] });
    expectError(supply.sent, "BadInstructionData");
    for (const length of [1, 31, 33, 63, 65, 96])
      expectError((await openPool(w, { ...ask, trailer: new Uint8Array(length).fill(5) })).sent, "BadInstructionData");
    expectOk((await openPool(w, { ...ask, operators: [op.address, op.address] })).sent);
  });

  test("a 143-byte house_open_campaign is accepted on kinds 9 to 18; kinds 1 to 5, 7 and 19 refuse the trailer (BadInstructionData), kinds 0 and 8 their zero feed first", async () => {
    const w = await poolsWorld();
    const ask = { target: targets[K.DammV2FeesAtLeast]!, deadlineAt: deadlineOf(w, K.DammV2FeesAtLeast) };
    const trailer = new Uint8Array(64);
    // Kinds 1 to 4 are built by the SDK as they are; kinds 5, 7 and 19 need the curve's config, the pool's four accounts or a Cake,
    // which the SDK builder asks for first, so each is the kind 1 instruction with its kind byte (offset 9, after the id) changed:
    // the trailer is refused before any account but the instruction's own ten is read. Kinds 0 and 8 name a price feed, which
    // the kit's zero feed fails first with FeedNotOnList (the trailer's refusal for them is the host test's); kind 6 is retired.
    const asKind = async (kind: number) => {
      const { ix } = await openingOf(w, { ...ask, kind: 1, metric: DAMM_POOL, trailer });
      const data = Uint8Array.from(ix.data!);
      data[9] = kind;
      return (await send(w, [{ ...ix, data }])) as Sent;
    };
    for (const kind of [1, 2, 3, 4, 5, 7, 19]) {
      try {
        expectError(await asKind(kind), "BadInstructionData");
      } catch (error) {
        throw new Error(`kind ${kind}: ${(error as Error).message}`);
      }
    }
    // Kinds 12 and 15 to 18: the trailer passes its own check and the opening stops where it stopped without one, at the kind's
    // reader: the DAMM pool is refused by its owner (kind 16 has no reader listed: by its number).
    for (const kind of [12, 15, 16, 17, 18]) {
      const sent = (await openPool(w, { ...ask, kind, metric: DAMM_POOL, trailer })).sent;
      expectError(sent, kind === 16 ? "ReaderKindNotOpen" : "ReaderWrongOwner");
    }
    for (const kind of [0, 8])
      expectError((await openPool(w, { ...ask, kind, metric: DAMM_POOL, trailer })).sent, "FeedNotOnList");
    // Kinds 11 to 14 open with it (their worlds are the tests above); kinds 9 and 10 are ./questions-pools-behaviour's.
    for (const kind of OPEN_KINDS)
      expectOk(
        (await openPool(w, { ...ask, kind, target: targets[kind]!, deadlineAt: deadlineOf(w, kind), trailer })).sent,
      );
  });
});
