/**
 * Purpose: questions 67, 100 and 81 on pots (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4, 6.4, 6.7 and 6.11, Sprint 54): the Cake's
 *          subjects on DAMM v2 pools' fee counters, through the binary in LiteSVM, in SOL and in USDC. The house opens the pot with
 *          an operator key (a counter is cheap to move), every baseline is read at birth, the measures are recorded together inside
 *          the grace after the deadline, and the pot is resolved, confirmed, tallied, finalized, settled and closed to the last unit:
 *          F4 "which pool earned the most" with its last answer "none grew", F11 "the order of three pools", and F7 "guess a pool's
 *          fees this week", whose measured value is the pool's growth. The refusals each carry their own error. Needs the SBF build.
 *          Filter: `bun test tests/ -t "counter pots"`.
 * Version: 0.1.0
 * Sprint:  54 (the Cake's subjects on sources 6 and 8)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, later } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { addresses, setClmm, setDamm } from "./questions-counters-kit";
import { joinPot, potConfirmIx } from "./questions-pot-flow";
import { ask, openPot, PotFormat, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { gone, settleAll } from "./questions-pot-settle-kit";
import { expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

const FORMATS =
  (1 << PotFormat.MultipleChoice) | (1 << PotFormat.Ranking) | (1 << PotFormat.Guess) | (1 << PotFormat.Ranges);
type Opened = Awaited<ReturnType<typeof opened>>;

/** The house opens `n` pools' pot of `format`; every pool counts 1,000 in field 0 at birth. */
async function opened(
  format: number,
  n: number,
  o: { usdc?: boolean; values?: bigint[]; over?: Record<string, unknown>; operator?: boolean } = {},
) {
  const w = await potWorld({ formats: FORMATS });
  const pools = await addresses(n);
  for (const pool of pools) setDamm(w, pool, { lpA: 1_000n });
  const operator = (await generateKeyPairSigner()).address;
  const a = ask(w, {
    format,
    usdc: o.usdc,
    counters: pools.map((pool) => ({ pool })),
    answerCount: format === PotFormat.Guess ? 0 : format === PotFormat.Ranking ? 6 : n + 1,
    values: o.values,
    operators: o.operator === false ? undefined : [operator, ZERO],
    ...o.over,
  });
  const at = await openPot(w, a, "house", { extra: pools });
  return { w, pools, a, at };
}

/** Every pool's counter at `1,000 + growth`, the clock inside the grace after the deadline, the measures recorded together. */
async function measure(r: Opened, growth: bigint[]) {
  setTime(r.w.client, (readPot(r.w, r.at.pot).deadline_at as bigint) + 30n);
  r.pools.forEach((pool, i) => setDamm(r.w, pool, { lpA: 1_000n + growth[i]! }));
  const mask = (1 << r.pools.length) - 1;
  return send(r.w, [cakeRecordIx(r.at.cake, r.at.pot, 1, mask, r.pools)]);
}

const baker = (w: Opened["w"], usdc: boolean) => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
const winnersOf = (r: Opened) =>
  [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => (readCake(r.w, r.at.cake).winners as number) & (1 << i));

/** Joins one baker per answer, measures, resolves and settles; returns who won and what each baker was paid. */
async function lifecycle(r: Opened, usdc: boolean, growth: bigint[], answers: number[]) {
  expectOk(r.at.sent);
  const unit = usdc ? 10n * USD : 10n ** 9n;
  const bakers = [];
  for (const answer of answers) {
    const b = await baker(r.w, usdc);
    expectOk(await joinPot(r.w, b, r.at, answer, unit));
    bakers.push(b);
  }
  expectOk(await measure(r, growth));
  expectOk(await send(r.w, [cakeResolveIx(r.at.cake, r.at.pot)]));
  const winners = winnersOf(r); // the Cake is closed with the pot
  expectOk(await send(r.w, [await potConfirmIx(r.w.team, r.at.pot)]));
  const pot = readPot(r.w, r.at.pot);
  const log = await settleAll(
    r.w,
    r.at,
    bakers.map((b) => b.address),
    { payer: pot.payer },
  );
  expect(gone(r.w, r.at.pot)).toBe(true);
  const paid = (who: Address) =>
    log
      .filter((l) => l.label === "pot_settle_entry")
      .flatMap((l) => l.sent.events)
      .map((e) => e.data as { baker: Address; paid: bigint })
      .find((d) => d.baker === who)?.paid as bigint;
  return { bakers, unit, paid, winners };
}

describe("counter pots: the opening", () => {
  test("the house opens four pools with an operator: baselines at birth, the answers one more than the pools", async () => {
    const r = await opened(PotFormat.MultipleChoice, 4);
    expectOk(r.at.sent);
    const cake = readCake(r.w, r.at.cake);
    expect([cake.format, cake.subject_count, cake.answer_count, cake.recorded]).toEqual([2, 4, 5, 0b0101_0101]);
    expect(cake.flags & 4).toBe(4);
    expect(cake.records.slice(0, 4).map((x: { baseline: bigint }) => x.baseline)).toEqual([
      1_000n,
      1_000n,
      1_000n,
      1_000n,
    ]);
    expect(cake.subjects.slice(0, 4).map((s: { account: Address }) => s.account)).toEqual(r.pools);
    expect(readPot(r.w, r.at.pot).answer_count).toBe(5);
    expectOk((await opened(PotFormat.MultipleChoice, 4, { usdc: true })).at.sent);
  });

  test("a wallet cannot open it, and the house needs an operator key", async () => {
    const w = await potWorld({ formats: FORMATS });
    const pools = await addresses(3);
    for (const pool of pools) setDamm(w, pool, { lpA: 1_000n });
    const a = ask(w, { counters: pools.map((pool) => ({ pool })), answerCount: 4 });
    expectError((await openPot(w, a, "paid", { extra: pools })).sent, "SourceNotPublic");
    expectError((await openPot(w, a, "house", { extra: pools })).sent, "CakeContentInvalid");
  });

  test("the formats a counter pot does not decide, and the counts", async () => {
    // F5 ranges on a counter needs the join lock this build does not have: refused until it is built.
    const ranges = await opened(PotFormat.Ranges, 1, { values: [100n, 200n, 300n], over: { answerCount: 4 } });
    expectError(ranges.at.sent, "CakeContentInvalid");
    // The same on three pools and four answers, which the counts alone would let through: only the format refuses it.
    expectError((await opened(PotFormat.Ranges, 3, { over: { answerCount: 4 } })).at.sent, "CakeContentInvalid");
    for (const [n, over] of [
      [8, {}], // eight pools, nine answers
      [4, { answerCount: 4 }], // no "none grew"
      [4, { orderDesc: 1 }], // "the most" has one order
      [4, { values: [1n] }], // a value no counter format reads
    ] as const) {
      const o = "values" in over ? { values: [...over.values] } : {};
      const r = await opened(PotFormat.MultipleChoice, n, { ...o, over: "values" in over ? {} : over });
      expectError(r.at.sent, "CakeContentInvalid");
    }
    expectError((await opened(PotFormat.Ranking, 4, { over: { answerCount: 6 } })).at.sent, "CakeContentInvalid");
    // Two pools are a duel, which kind 19 asks: F4 and F11 say so as they do on prices.
    expectError((await opened(PotFormat.MultipleChoice, 2)).at.sent, "DegenerateQuestion");
    expectError((await opened(PotFormat.Ranking, 2)).at.sent, "DegenerateQuestion");
    // A field the pool's source does not have, a subject in the second basket, a direction: a pot's subjects name none.
    const marks = [{ field: 4 }, { field: 0, group: 1 }, { field: 0, direction: 1 }] as const;
    for (const mark of marks) {
      const w = await potWorld({ formats: FORMATS });
      const pools = await addresses(3);
      for (const pool of pools) setDamm(w, pool, { lpA: 1_000n });
      const a = ask(w, {
        counters: pools.map((pool) => ({ pool })),
        answerCount: 4,
        operators: [(await generateKeyPairSigner()).address, ZERO],
        marks: [mark, {}, {}],
      });
      expectError((await openPot(w, a, "house", { extra: pools })).sent, "CakeContentInvalid");
    }
    expectOk((await opened(PotFormat.Ranking, 3)).at.sent);
  });

  test("every pool counts in the first pool's mint, and the owner is checked before a byte", async () => {
    const w = await potWorld({ formats: FORMATS });
    const pools = await addresses(3);
    for (const pool of pools) setDamm(w, pool, { lpA: 1_000n });
    const operator = (await generateKeyPairSigner()).address;
    const asked = (marks: { field: number; source?: number }[]) =>
      ask(w, {
        counters: pools.map((pool, i) => ({ pool, field: marks[i]!.field, source: marks[i]!.source })),
        answerCount: 4,
        operators: [operator, ZERO],
      });
    // Field 1 counts in token B (USDC), field 0 in token A (wrapped SOL).
    expectError(
      (await openPot(w, asked([{ field: 0 }, { field: 1 }, { field: 0 }]), "house", { extra: pools })).sent,
      "SubjectsNotComparable",
    );
    // A CLMM pool counting wrapped SOL beside DAMM v2 pools of wrapped SOL is one mint (the pair is not a duel).
    setClmm(w, pools[1]!, { fees0: 1_000n });
    const mixed = asked([{ field: 0 }, { field: 0, source: 8 }, { field: 0 }]);
    expectOk((await openPot(w, mixed, "house", { extra: pools })).sent);
    // A CLMM pool named as a DAMM v2 one: the owner is read before a byte.
    const wrong = asked([{ field: 0 }, { field: 0 }, { field: 0 }]);
    expectError((await openPot(w, wrong, "house", { extra: pools })).sent, "ReaderWrongOwner");
  });
});

describe("counter pots: the verdict and the settlement to the last unit", () => {
  for (const usdc of [false, true]) {
    const name = usdc ? "USDC" : "SOL";
    test(`${name}, 67: the pool that earned the most wins, and the pot closes to the unit`, async () => {
      const r = await opened(PotFormat.MultipleChoice, 4, { usdc });
      const { bakers, unit, paid, winners } = await lifecycle(r, usdc, [10n, 20n, 500n, 30n], [0, 2, 2, 3]);
      expect(winners).toEqual([2]);
      expect(paid(bakers[0]!.address)).toBe(0n);
      expect(paid(bakers[1]!.address) > unit).toBe(true);
    });

    test(`${name}, 67: when no pool earned a thing, the last answer wins`, async () => {
      const r = await opened(PotFormat.MultipleChoice, 4, { usdc });
      const { bakers, unit, paid, winners } = await lifecycle(r, usdc, [0n, 0n, 0n, 0n], [0, 4, 4, 2]);
      expect(winners).toEqual([4]);
      expect(paid(bakers[1]!.address) > unit).toBe(true);
    });

    test(`${name}, 67: two pools that earned the same win together`, async () => {
      const r = await opened(PotFormat.MultipleChoice, 4, { usdc });
      const { winners } = await lifecycle(r, usdc, [70n, 5n, 70n, 0n], [0, 1, 2, 3]);
      expect(winners).toEqual([0, 2]);
    });

    test(`${name}, 100: the order of three pools by what they earned`, async () => {
      const r = await opened(PotFormat.Ranking, 3, { usdc });
      // Pool 0 earned 30, pool 1 10, pool 2 20: the order (0, 2, 1) is the second of the six (lexicographic index 1).
      const { winners } = await lifecycle(r, usdc, [30n, 10n, 20n], [0, 1, 5]);
      expect(winners).toEqual([1]);
    });
  }

  test("100: the lowest first with order_desc 1, and tied pools make several orders win", async () => {
    const low = await opened(PotFormat.Ranking, 3, { over: { orderDesc: 1 } });
    expect((await lifecycle(low, false, [30n, 10n, 20n], [0, 1, 3])).winners).toEqual([3]); // (1, 2, 0), the fourth of the six
    const tied = await opened(PotFormat.Ranking, 3);
    expect((await lifecycle(tied, false, [20n, 20n, 20n], [0, 1, 2])).winners).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe("counter pots: the measure", () => {
  test("recorded together, inside the grace, once, from each subject's own pool; a lapsed record voids the pot", async () => {
    const r = await opened(PotFormat.MultipleChoice, 3);
    expectOk(r.at.sent);
    const deadline = readPot(r.w, r.at.pot).deadline_at as bigint;
    const record = (mask: number, pools = r.pools, what = 1) =>
      send(r.w, [cakeRecordIx(r.at.cake, r.at.pot, what, mask, pools)]);
    expectError(await record(0b111), "RecordOutOfWindow"); // before the deadline
    setTime(r.w.client, deadline + 30n);
    expectError(await record(0b011, r.pools.slice(0, 2)), "RecordIncomplete"); // not every subject
    expectError(await record(0b111, [r.pools[1]!, r.pools[0]!, r.pools[2]!]), "SubjectMismatch");
    expectError(await record(0b111, r.pools, 0), "RecordAlreadyMade"); // the baseline was read at birth
    expectError(await send(r.w, [cakeResolveIx(r.at.cake, r.at.pot)]), "NotResolvableYet");
    setTime(r.w.client, deadline + 300n);
    expectError(await record(0b111), "RecordOutOfWindow"); // the grace is [deadline, deadline + 300)
    expectOk(await send(r.w, [cakeResolveIx(r.at.cake, r.at.pot)])); // never recorded: a technical failure, everything back
    expect(readCake(r.w, r.at.cake).state).toBe(2);
    expect(readCake(r.w, r.at.cake).void_reason).toBe(P.VoidReason.MissedWindow);
    later(r.w, 1n);
  });

  test("a second record is refused", async () => {
    const r = await opened(PotFormat.MultipleChoice, 3);
    expectOk(await measure(r, [1n, 2n, 3n]));
    expectError(await send(r.w, [cakeRecordIx(r.at.cake, r.at.pot, 1, 0b111, r.pools)]), "RecordAlreadyMade");
    void now;
  });
});
