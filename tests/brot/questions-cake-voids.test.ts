/**
 * Purpose: every void a kind 19 price duel reaches (QUESTION-FORMATS-SPEC 1.0.3 section 3.4's table and section 7.10),
 *          through the binary in LiteSVM, and the records the program refuses: a baseline published more than 60 s
 *          after the opening's minute (`StaleFeed`), a measure in another exponent (`ExponentChanged`), a measure nobody
 *          made inside the price grace and a Cake left unresolved 30 days after its deadline (`MissedWindow`), all house
 *          failures that return every entry and the opening fee; a baseline at zero (`UnreadableAccount`), an outside
 *          cause that keeps the fee; a proof not first at its moment, outside its window, of another feed, a measure
 *          before its baseline, a record made twice, a record or a resolution forwarded by another program, and a
 *          campaign resolved before its Cake. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 voids"`.
 * Version: 0.1.0
 * Sprint:  47 (the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, type Instruction } from "@solana/kit";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { anyAddress } from "./resolve-support";
import { readCampaign } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, openCake, postPrice, proofsAt } from "./questions-cake-flow";
import { CakeState, cakeWorld, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { cakeMarks, readCake } from "./questions-cake-read";
import { bake, settleAll } from "./questions-clock-settle";
import { expectError, expectOk, now, send, setTime, type World } from "./setup";

const WEEK = 7n * P.DAY;
const E8 = 100_000_000n;
const SOL = "pyth-sol-usd-devnet";
const ETH = "pyth-eth-usd-devnet";
const { HouseFailure, Outside } = { HouseFailure: "house", Outside: "outside" } as const;

/** A paid SOL-against-ETH duel opened now, two bakers in. */
async function opened(usdc = false) {
  const w = await cakeWorld();
  const t0 = now(w.client);
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.PythPrice, group: 0, feed: "SOL" },
      { source: Source.PythPrice, group: 1, feed: "ETH" },
    ],
    deadlineAt: onGrid(t0 + WEEK),
    usdc,
  };
  const o = await openCake(w, ask);
  expectOk(o.sent);
  const baked = await bake(w, o.campaign, usdc);
  return { w, o, ask, opens: minuteOf(t0), ...baked };
}

/** Resolves the Cake and the campaign; then settles and checks who got what for a void of `cls`. */
async function voided(w: World, o: { cake: any; campaign: any }, reason: number, cls: string, b: any) {
  expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
  expect([readCake(w, o.cake).state, readCake(w, o.cake).void_reason]).toEqual([CakeState.Void, reason]);
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
  const c = readCampaign(w, o.campaign);
  expect([c.outcome, c.void_reason]).toEqual([P.Outcome.Void, reason]);
  const settled = await settleAll(w as any, o.campaign, b.bakers);
  expect(settled.paid).toEqual(b.spent);
  const prize = c.prize_lamports as bigint;
  const fee = c.opening_fee_lamports as bigint;
  expect(settled.toOpener).toBe(cls === HouseFailure ? prize + fee : prize);
}

/** `ix` forwarded by the test-only CPI proxy (tests/programs/cpi-proxy). */
async function forwarded(w: World, ix: Instruction): Promise<Instruction> {
  const proxy = await anyAddress();
  w.client.svm.addProgramFromFile(proxy, P.CPI_PROXY_SO);
  const target = { address: P.PROGRAM_ID, role: AccountRole.READONLY };
  return { programAddress: proxy, accounts: [target, ...(ix.accounts ?? [])], data: ix.data };
}

describe("kind 19 voids", () => {
  test("a baseline published 61 s after the opening's minute is stale: StaleFeed, a house failure", async () => {
    const s = await opened();
    const proofs = await proofsAt(s.w, s.opens, [[SOL, 100n * E8]], 61n);
    const [eth] = await proofsAt(s.w, s.opens, [[ETH, 3_000n * E8]]);
    expectOk(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b11, [proofs[0]!, eth!])]));
    expect(cakeMarks(s.w, s.o.cake).stale).toBe(0b1);
    await voided(s.w, s.o, P.VoidReason.StaleFeed, HouseFailure, s);
  });

  test("a measure in another exponent: ExponentChanged, a house failure", async () => {
    const s = await opened(true);
    expectOk(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b11, await baselines(s))]));
    setTime(s.w.client, s.ask.deadlineAt + 10n);
    const measures = await proofsAt(s.w, s.ask.deadlineAt, [[SOL, 1_100n * E8]], 2n, -9);
    const [eth] = await proofsAt(s.w, s.ask.deadlineAt, [[ETH, 3_100n * E8]]);
    expectOk(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 1, 0b11, [measures[0]!, eth!])]));
    expect(cakeMarks(s.w, s.o.cake).exponentChanged).toBe(0b10);
    await voided(s.w, s.o, P.VoidReason.ExponentChanged, HouseFailure, s);
  });

  test("no measure inside the 24-hour price grace: MissedWindow, a house failure", async () => {
    const s = await opened();
    expectOk(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b11, await baselines(s))]));
    setTime(s.w.client, s.ask.deadlineAt + 86_400n);
    expectError(await send(s.w, [cakeResolveIx(s.o.cake, s.o.campaign)]), "NotResolvableYet");
    setTime(s.w.client, s.ask.deadlineAt + 86_401n);
    const late = await proofsAt(s.w, s.ask.deadlineAt, [[SOL, 110n * E8]]);
    expectError(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 1, 0b01, late)]), "RecordOutOfWindow");
    await voided(s.w, s.o, P.VoidReason.MissedWindow, HouseFailure, s);
  });

  test("every record made, but the Cake unresolved 30 days after its deadline: MissedWindow (the backstop)", async () => {
    const s = await opened();
    expectOk(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b11, await baselines(s))]));
    setTime(s.w.client, s.ask.deadlineAt + 5n);
    expectOk(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 1, 0b11, await measures(s))]));
    setTime(s.w.client, s.ask.deadlineAt + 30n * P.DAY + 1n);
    await voided(s.w, s.o, P.VoidReason.MissedWindow, HouseFailure, s);
  });

  test("a baseline at zero cannot be a ratio's base: UnreadableAccount, an outside cause that keeps the fee", async () => {
    const s = await opened();
    const proofs = await proofsAt(s.w, s.opens, [
      [SOL, 0n],
      [ETH, 3_000n * E8],
    ]);
    expectOk(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b11, proofs)]));
    setTime(s.w.client, s.ask.deadlineAt + 5n);
    expectOk(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 1, 0b11, await measures(s))]));
    await voided(s.w, s.o, P.VoidReason.UnreadableAccount, Outside, s);
  });

  test("records refused: not first, outside the window, another feed, a measure first, twice; a campaign before its Cake", async () => {
    const s = await opened();
    const notFirst = await postPrice(s.w, SOL, { price: 100n * E8, publishTime: s.opens + 3n, prev: s.opens });
    expectError(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b01, [notFirst])]), "RecordProofNotFirst");
    const btc = await postPrice(s.w, "pyth-btc-usd-devnet", {
      price: E8,
      publishTime: s.opens + 2n,
      prev: s.opens - 1n,
    });
    expectError(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b01, [btc])]), "PriceWrongFeed");
    expectError(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 1, 0b01, [btc])]), "RecordOutOfWindow");
    setTime(s.w.client, s.ask.deadlineAt + 5n);
    expectError(
      await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 1, 0b01, await measures(s))]),
      "BaselineNotRecorded",
    );
    setTime(s.w.client, s.opens + 86_401n);
    expectError(
      await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b11, await baselines(s))]),
      "RecordOutOfWindow",
    );
    setTime(s.w.client, s.opens + 100n);
    const once = await baselines(s);
    expectOk(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b11, once)]));
    expectError(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b01, once)]), "RecordAlreadyMade");
    expectError(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b100, once)]), "BadInstructionData");
    expectError(await send(s.w, [cakeRecordIx(s.o.cake, s.o.campaign, 2, 0b01, once)]), "InstructionNotBuilt");
    const resolve = buildResolveCampaign({ campaign: s.o.campaign, metricAccount: s.o.cake });
    expectError(await send(s.w, [resolve]), "NotResolvableYet");
  });

  test("a record and a resolution forwarded by another program are CakeNotTopLevel", async () => {
    const s = await opened();
    const record = cakeRecordIx(s.o.cake, s.o.campaign, 0, 0b11, await baselines(s));
    expectError(await send(s.w, [await forwarded(s.w, record)]), "CakeNotTopLevel");
    expectError(await send(s.w, [await forwarded(s.w, cakeResolveIx(s.o.cake, s.o.campaign))]), "CakeNotTopLevel");
    expectOk(await send(s.w, [record]));
  });
});

/** Both baselines at the opening's minute, SOL 100 and ETH 3,000. */
const baselines = (s: { w: World; opens: bigint }) =>
  proofsAt(s.w, s.opens, [
    [SOL, 100n * E8],
    [ETH, 3_000n * E8],
  ]);
/** Both measures at the deadline, SOL 110 and ETH 3,100. */
const measures = (s: { w: World; ask: CakeAsk }) =>
  proofsAt(s.w, s.ask.deadlineAt, [
    [SOL, 110n * E8],
    [ETH, 3_100n * E8],
  ]);
