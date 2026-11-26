/**
 * Purpose: F10 "how many" (question 97's shape on the three feeds with fixtures) and F11 "the ranking" (98), through the
 *          binary in LiteSVM, in SOL and in USDC (QUESTION-FORMATS-SPEC 1.0.5 sections 6.10, 6.11 and 15; Sprint 51): the
 *          counts in their ranges and the orders consistent with the changes (ties make several win), a change past M
 *          strictly, the shape's refusals, a Pyth failure voiding as the house's, and each pot taken to its close with
 *          every unit at a named payee. Needs the SBF build. Filter: `bun test tests/ -t "new formats"`.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { readCake } from "./questions-cake-read";
import { joinPot } from "./questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld } from "./questions-pot-kit";
import { recordAll, resolvePot } from "./questions-pot-records";
import { closeOut } from "./questions-new-kit";
import { cakeResolveIx } from "./questions-cake-flow";
import { expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { readPot } from "./questions-pot-kit";
import { USD, usdcBaker } from "./usdc-support";

const FORMATS = (1 << 2) | (1 << PotFormat.HowMany) | (1 << PotFormat.Ranking);
const HUNDRED = [100n * E8, 100n * E8, 100n * E8];

/** F10 on BTC, SOL and ETH: ranges {0}, {1}, {2 or 3}; M in bps; `down` asks the cheaper. */
const countAsk = (
  w: Parameters<typeof ask>[0],
  over: { m?: bigint; down?: boolean; usdc?: boolean; edges?: bigint[] } = {},
) => {
  const edges = over.edges ?? [1n, 2n];
  return ask(w, {
    format: PotFormat.HowMany,
    answerCount: edges.length + 1,
    values: [...edges, ...Array<bigint>(7 - edges.length).fill(0n), over.m ?? 0n],
    orderDesc: over.down ? 1 : 0,
    usdc: over.usdc,
  });
};

async function outcome(
  a: (w: Awaited<ReturnType<typeof potWorld>>) => ReturnType<typeof ask>,
  to: bigint[],
  from = HUNDRED,
) {
  const w = await potWorld({ formats: FORMATS });
  const at = await openPot(w, a(w), "paid");
  expectOk(at.sent);
  expectOk(await fundedWallet(w, 10n).then((b) => joinPot(w, b, at, 0, P.SOL)));
  await resolvePot(w, at, from, to);
  return readCake(w, at.cake);
}

describe("new formats: F10 how many", () => {
  test("a count falls in its range, a change past M strictly, an equal end never counts", async () => {
    const up = (m: bigint) => (w: Awaited<ReturnType<typeof potWorld>>) => countAsk(w, { m });
    // 110 up, 100 equal, 90 down: one of three rose.
    expect((await outcome(up(0n), [110n * E8, 100n * E8, 90n * E8])).winners).toBe(0b010);
    // Two rose: the last range, {2 or 3}.
    expect((await outcome(up(0n), [110n * E8, 120n * E8, 90n * E8])).winners).toBe(0b100);
    // None rose: the first.
    expect((await outcome(up(0n), [100n * E8, 100n * E8, 90n * E8])).winners).toBe(0b001);
    // M = 500 bps: 105 is not past 5% (strictly), 105.00000001 is.
    expect((await outcome(up(500n), [105n * E8, 105n * E8 + 1n, 90n * E8])).winners).toBe(0b010);
    // The cheaper: 90 and 95 fell, 100 equal does not count, past M = 500 bps only 90 and, at 95, not.
    const down = (m: bigint) => (w: Awaited<ReturnType<typeof potWorld>>) => countAsk(w, { m, down: true });
    expect((await outcome(down(0n), [90n * E8, 95n * E8, 100n * E8])).winners).toBe(0b100);
    expect((await outcome(down(500n), [90n * E8, 95n * E8, 100n * E8])).winners).toBe(0b010);
    expect((await outcome(down(500n), [95n * E8, 96n * E8, 100n * E8])).winners).toBe(0b001);
  });

  test("the shape: its refusals each with their own error", async () => {
    const w = await potWorld({ formats: FORMATS });
    const open = async (over: Parameters<typeof countAsk>[1]) => (await openPot(w, countAsk(w, over), "paid")).sent;
    for (const edges of [
      [2n, 1n],
      [1n, 1n],
      [0n, 2n],
      [1n, 4n],
    ])
      expectError(await open({ edges }), "CakeContentInvalid");
    expectError(await open({ m: 10_000n, down: true }), "CakeContentInvalid");
    expectError(await open({ m: -1n }), "CakeContentInvalid");
    expectOk(await open({ m: 9_999n, down: true }));
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: opens, takes joins, records, resolves, is reviewed, tallied, settled and closed to the last unit`, async () => {
      const w = await potWorld({ formats: FORMATS });
      const at = await openPot(w, countAsk(w, { usdc }), "paid");
      expectOk(at.sent);
      const unit = usdc ? 10n * USD : P.SOL;
      const bakers = [];
      for (let i = 0; i < 3; i++) bakers.push(usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n));
      for (const [i, b] of bakers.entries()) expectOk(await joinPot(w, b, at, i, BigInt(i + 1) * unit));
      await resolvePot(w, at, HUNDRED, [110n * E8, 120n * E8, 90n * E8]);
      expect(readCake(w, at.cake).winners).toBe(0b100);
      await closeOut(w, at, bakers, usdc);
    });
  }

  test("a Pyth failure on any subject voids the question as the house's failure", async () => {
    const w = await potWorld({ formats: FORMATS });
    const at = await openPot(w, countAsk(w), "paid");
    expectOk(await recordAll(w, at, 0, HUNDRED).then((r) => r.sent));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, HUNDRED, 61n)).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    const cake = readCake(w, at.cake);
    expect([cake.state, cake.void_reason]).toEqual([2, P.VoidReason.StaleFeed]);
  });
});

describe("new formats: F11 the ranking", () => {
  const rankAsk = (w: Parameters<typeof ask>[0], over: { down?: boolean; usdc?: boolean } = {}) =>
    ask(w, { format: PotFormat.Ranking, answerCount: 6, orderDesc: over.down ? 1 : 0, usdc: over.usdc });

  test("the six orders in lexicographic order, ties making every consistent order win", async () => {
    const r = (to: bigint[], down = false) => outcome((w) => rankAsk(w, { down }), to).then((c) => c.winners);
    // Changes +10%, +30%, +20%: highest first is subjects 1, 2, 0 = order 3 ([1,2,0]).
    expect(await r([110n * E8, 130n * E8, 120n * E8])).toBe(0b001000);
    // The same, lowest first: 0, 2, 1 = order 1.
    expect(await r([110n * E8, 130n * E8, 120n * E8], true)).toBe(0b000010);
    // Subjects 0 and 1 tie at +10%, subject 2 +20%: orders [2,0,1] and [2,1,0] both win.
    expect(await r([110n * E8, 110n * E8, 120n * E8])).toBe(0b110000);
    // All tie: every order wins.
    expect(await r(HUNDRED)).toBe(0b111111);
    // Each order from each side: 0,1,2 is the highest first when 0 rose most.
    expect(await r([130n * E8, 120n * E8, 110n * E8])).toBe(0b000001);
    expect(await r([110n * E8, 120n * E8, 130n * E8])).toBe(0b100000);
  });

  test("two subjects are F3's, a ranking names exactly six answers and no value", async () => {
    const w = await potWorld({ formats: FORMATS });
    const open = async (over: Record<string, unknown>) => (await openPot(w, { ...rankAsk(w), ...over }, "paid")).sent;
    expectError(await open({ feeds: ["BTC", "SOL"], answerCount: 6 }), "DegenerateQuestion");
    expectError(await open({ answerCount: 5 }), "CakeContentInvalid");
    expectError(await open({ values: [1n] }), "CakeContentInvalid");
    expectOk(await open({}));
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: opens, takes joins, records, resolves, is reviewed, tallied, settled and closed to the last unit`, async () => {
      const w = await potWorld({ formats: FORMATS });
      const at = await openPot(w, rankAsk(w, { usdc }), "paid");
      expectOk(at.sent);
      const unit = usdc ? 10n * USD : P.SOL;
      const bakers = [];
      for (let i = 0; i < 4; i++) bakers.push(usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n));
      for (const [i, b] of bakers.entries()) expectOk(await joinPot(w, b, at, [0, 3, 3, 5][i]!, BigInt(i + 1) * unit));
      await resolvePot(w, at, HUNDRED, [110n * E8, 130n * E8, 120n * E8]);
      expect(readCake(w, at.cake).winners).toBe(0b001000);
      await closeOut(w, at, bakers, usdc);
    });
  }
});
