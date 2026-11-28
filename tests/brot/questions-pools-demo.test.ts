/**
 * Purpose: house demonstrations of kinds 9 to 18 (QUESTION-FORMATS-SPEC sections 5.3 and 7.9, rule 4; Sprint 53): a campaign
 *          the house opened refuses on each of the four join paths (`user_join_campaign`, `user_join_with_voucher`,
 *          `seeder_join_campaign`, `sponsor_join_campaign`) the house opener, the team keys, the admin and the two operator
 *          keys `house_open_campaign` copied into the campaign's reserve (`OperatorCannotJoin`); any other wallet joins; a
 *          campaign a wallet opened refuses none of them. The keys ride an optional 64-byte trailer of the instruction's data:
 *          what it stores (offsets 766 to 829, byte 765 untouched) and what it refuses. Kinds 11 to 14 run on the pools of
 *          ./questions-pools-kit.ts, kind 9 (Sprint 46's house opening, whose rule this sprint adds) on the Clock. Needs the
 *          SBF build (the devnet one). Filter: `bun test tests/ -t "house demonstration of kinds"`.
 * Version: 0.1.0
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, type Address, type KeyPairSigner } from "@solana/kit";

import { join } from "./flows";
import { version } from "./p1-support";
import * as P from "./program";
import { CLOCK_SYSVAR, opened as openedClock, questionsWorld, S0 } from "./questions-clock-kit";
import { DAMM_POOL, KINDS, openedPool, openPool, poolsWorld, REAL } from "./questions-pools-kit";
import { sealedEntry } from "./sealed-support";
import { accountData, expectError, expectOk, fundedWallet, now, type Sent } from "./setup";
import type { UsdcWorld } from "./usdc-support";
import { load, seed, spend } from "./vouchers";

const WEEK = 7n * P.DAY;
const K = P.ReaderKind;
const targets: Record<number, bigint> = {
  [K.DammV2FeesAtLeast]: REAL.dammProtocolA + 17n * P.SOL,
  [K.AmmLockedLpAtLeast]: 1_500_000n,
  [K.ClmmFeesAtLeast]: REAL.clmmFees0 + 300n * P.SOL,
  [K.DbcGraduatedWithin]: 3n * P.DAY,
};
const key = (a: Address) => getAddressEncoder().encode(a) as Uint8Array;

/** Each of the four joins by `who` on `campaign`: the user join, a voucher's, a seeder's, a sealed one. */
async function fourJoins(w: UsdcWorld, who: KeyPairSigner, campaign: Address): Promise<Sent[]> {
  const sent: Sent[] = [];
  sent.push(await join(w, who, campaign, { side: P.Side.Yes, amount: P.SOL }));
  expectOk(await load(w, w.voucherAuthority, who.address, P.SOL));
  sent.push(await spend(w, who, campaign));
  sent.push(await seed(w, who, campaign, 10n, { expectedParamsVersion: await version(w) }));
  sent.push(await sealedEntry(w, who, campaign, { side: P.Side.No, entryUsd: 10n }));
  return sent;
}

describe("house demonstration of kinds 11 to 14", () => {
  for (const kind of KINDS) {
    test(`kind ${kind}: its operators, the house opener, a team key and the admin cannot join it, on any of the four paths`, async () => {
      const w = await poolsWorld();
      const [op1, op2] = [await fundedWallet(w), await fundedWallet(w)];
      const o = await openedPool(w, {
        kind,
        target: targets[kind]!,
        deadlineAt: now(w.client) + WEEK,
        operators: [op1.address, op2.address],
      });
      for (const who of [op1, op2, w.opener, w.team, w.admin])
        for (const sent of await fourJoins(w, who, o.campaign)) expectError(sent, "OperatorCannotJoin");
      const anyone = await fundedWallet(w);
      expectOk(await join(w, anyone, o.campaign, { side: P.Side.No, amount: P.SOL }));
    });
  }

  test("the two keys are stored at offsets 766 to 829, once, and byte 765 is untouched", async () => {
    const w = await poolsWorld();
    const [op1, op2] = [await fundedWallet(w), await fundedWallet(w)];
    const kind = K.DammV2FeesAtLeast;
    const deadlineAt = now(w.client) + WEEK;
    const named = await openedPool(w, {
      kind,
      target: targets[kind]!,
      deadlineAt,
      operators: [op1.address, op2.address],
    });
    const data = accountData(w, named.campaign);
    expect([...data.slice(766, 798)]).toEqual([...key(op1.address)]);
    expect([...data.slice(798, 830)]).toEqual([...key(op2.address)]);
    expect(data[765]).toBe(0);
    // One key only: the second slot stays zero, and a trailer of two zero keys writes nothing.
    const one = await openedPool(w, { kind, target: targets[kind]! + 1n, deadlineAt, operators: [op1.address] });
    const oneData = accountData(w, one.campaign);
    expect([...oneData.slice(766, 798)]).toEqual([...key(op1.address)]);
    expect(oneData.slice(798, 830).every((b) => b === 0)).toBe(true);
    const none = await openedPool(w, { kind, target: targets[kind]! + 2n, deadlineAt, operators: [] });
    expect(
      accountData(w, none.campaign)
        .slice(765, 830)
        .every((b) => b === 0),
    ).toBe(true);
  });

  test("a house campaign with no operator is still a demonstration: the house, the team and the admin cannot join it", async () => {
    const w = await poolsWorld();
    const o = await openedPool(w, {
      kind: K.ClmmFeesAtLeast,
      target: targets[K.ClmmFeesAtLeast]!,
      deadlineAt: now(w.client) + WEEK,
    });
    for (const who of [w.opener, w.team, w.admin])
      for (const sent of await fourJoins(w, who, o.campaign)) expectError(sent, "OperatorCannotJoin");
    expectOk(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.Yes, amount: P.SOL }));
  });

  test("a campaign a wallet opened refuses none of them: its operators' keys are nothing there", async () => {
    const w = await poolsWorld();
    const o = await openedPool(w, {
      kind: K.DammV2FeesAtLeast,
      target: targets[K.DammV2FeesAtLeast]!,
      deadlineAt: now(w.client) + WEEK,
      path: "paid",
    });
    expectOk(await join(w, w.team, o.campaign, { side: P.Side.Yes, amount: P.SOL }));
    expectOk(await join(w, w.opener, o.campaign, { side: P.Side.No, amount: P.SOL }));
  });
});

describe("house demonstration of kinds 9 to 18, the trailer", () => {
  test("a trailer rides only a kind 9 to 18, and only whole: any other length or kind is BadInstructionData", async () => {
    const w = await poolsWorld();
    const op = await fundedWallet(w);
    const ask = { kind: K.DammV2FeesAtLeast, target: targets[K.DammV2FeesAtLeast]!, deadlineAt: now(w.client) + WEEK };
    // Kind 1 (SupplyAtMost) takes no operator: two zero keys after its arguments are refused all the same.
    const supply = await openPool(w, { ...ask, kind: K.SupplyAtMost, metric: DAMM_POOL, operators: [] });
    expectError(supply.sent, "BadInstructionData");
    for (const length of [1, 31, 33, 63, 65, 96])
      expectError((await openPool(w, { ...ask, trailer: new Uint8Array(length).fill(5) })).sent, "BadInstructionData");
    expectOk((await openPool(w, { ...ask, operators: [op.address, op.address] })).sent);
  });

  test("kind 9, Sprint 46's house opening, now refuses the house, the team and the admin as well", async () => {
    const w = await questionsWorld();
    const deadlineAt = now(w.client) + WEEK;
    const o = await openedClock(w, {
      kind: K.ClockAtLeast,
      metric: CLOCK_SYSVAR,
      target: S0 + 2_000_000n,
      deadlineAt,
      path: "house",
    });
    for (const who of [w.opener, w.team, w.admin])
      for (const sent of await fourJoins(w, who, o.campaign)) expectError(sent, "OperatorCannotJoin");
    expectOk(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.Yes, amount: P.SOL }));
  });
});
