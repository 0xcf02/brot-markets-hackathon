/**
 * Purpose: the three house demonstrations of Sprint 51 on Meteora DBC curves, through the binary in LiteSVM on the real DBC pool
 *          bytes captured from mainnet (QUESTION-FORMATS-SPEC 1.0.5 sections 3.2, 3.4, 6.8 to 6.10 and 7.9): question 87
 *          "which of two curves graduates first" (F8: the race's book applies to stamps), 91 "on which day a curve graduates"
 *          (F9) and 95 "how many of ten graduate within a day" (F10), each taken to its close to the last unit in SOL and in
 *          USDC. A stamp is the curve's own `finish_curve_timestamp`. Needs the SBF build. Filter:
 *          `bun test tests/ -t "new stamps"`.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { book, closeOut } from "./questions-new-kit";
import { joinPot } from "./questions-pot-flow";
import { addressBytes, ask, openPot, PotFormat, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { setFixture } from "./readers";
import { expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

const FORMATS = (1 << 2) | (1 << PotFormat.Race) | (1 << PotFormat.When) | (1 << PotFormat.HowMany);
const AT = { migrationProgress: 308, finishCurveTimestamp: 344 } as const;
const DAY = 86_400n;
type World = Awaited<ReturnType<typeof potWorld>>;

/** The captured stage-0 pool at `at`, with a completed curve's stage and stamp written over it. */
function writeCurve(w: World, at: Address, c: { stage?: number; stamp?: bigint } = {}) {
  setFixture(w.client, "dbc-pool-stage0", {
    at,
    mutate: (_: Uint8Array, view: DataView) => {
      if (c.stage !== undefined) view.setUint8(AT.migrationProgress, c.stage);
      if (c.stamp !== undefined) view.setBigUint64(AT.finishCurveTimestamp, c.stamp, true);
    },
  });
}

/** `n` curves on their way, in the ascending address order the canonical question wants. */
async function curves(w: World, n: number) {
  const made = await Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address));
  made.sort((a, b) => Buffer.compare(addressBytes(a), addressBytes(b)));
  for (const at of made) writeCurve(w, at);
  return made;
}

type Kind = "race" | "when" | "count";
async function opened(kind: Kind, o: { usdc?: boolean; n?: number; bounds?: bigint[]; edges?: bigint[] } = {}) {
  const w = await potWorld({ formats: FORMATS });
  const n = o.n ?? (kind === "race" ? 2 : kind === "when" ? 1 : 4);
  const list = await curves(w, n);
  const operator = (await generateKeyPairSigner()).address;
  const t = now(w.client);
  const bounds = o.bounds ?? [t + 2n * DAY, t + 4n * DAY];
  const edges = o.edges ?? [1n, 3n];
  const shape =
    kind === "race"
      ? { format: PotFormat.Race, answerCount: n + 1, marks: list.map(() => ({ field: 0 })) }
      : kind === "when"
        ? { format: PotFormat.When, answerCount: bounds.length + 2, values: bounds, marks: [{ field: 0 }] }
        : { format: PotFormat.HowMany, answerCount: edges.length + 1, values: edges };
  const a = ask(w, { curves: list, usdc: o.usdc, operators: [operator, ZERO], ...shape });
  const at = await openPot(w, a, "house", { extra: list });
  return { w, at, list, a, t, bounds, deadline: readPot(w, at.pot).deadline_at as bigint };
}
type Opened = Awaited<ReturnType<typeof opened>>;

/** Graduates curve `i` at `stamp`, and records it. */
async function graduate(o: Opened, i: number, stamp: bigint) {
  writeCurve(o.w, o.list[i]!, { stage: 1, stamp });
  return send(o.w, [cakeRecordIx(o.at.cake, o.at.pot, 2, 1 << i, [o.list[i]!])]);
}
const baker = (w: World, usdc: boolean) => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));

describe("new stamps: question 87, a race of two curves", () => {
  test("opens only as the house's demonstration, with two curves and a last answer", async () => {
    const o = await opened("race");
    expectOk(o.at.sent);
    expect([readPot(o.w, o.at.pot).answer_count, book(o.w, o.at).closes - o.deadline]).toEqual([3, 3_600n]);
    const w = await potWorld({ formats: FORMATS });
    const list = await curves(w, 2);
    const a = ask(w, { curves: list, format: PotFormat.Race, answerCount: 3, marks: [{ field: 0 }, { field: 0 }] });
    expectError((await openPot(w, a, "paid", { extra: list })).sent, "SourceNotPublic");
    expectError((await openPot(w, a, "house", { extra: list })).sent, "CakeContentInvalid");
  });

  test("the earliest stamp wins and closes the book one review window later; a later stamp is refused, an earlier one is taken", async () => {
    const o = await opened("race");
    const t = o.t + 3_600n;
    setTime(o.w.client, t + 100n);
    expectOk(await graduate(o, 1, t));
    const first = book(o.w, o.at);
    expect([first.info, first.closes]).toEqual([t, t + 100n + BigInt(first.hold)]);
    // The other curve graduated earlier than the first recorded: its stamp is taken while the book is open.
    expectOk(await graduate(o, 0, t - 60n));
    expect(book(o.w, o.at).closes).toBe(first.closes);
    expect(book(o.w, o.at).info).toBe(t - 60n);
    expectError(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]), "NotResolvableYet");
    setTime(o.w.client, first.closes);
    expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    expect(readCake(o.w, o.at.cake).winners).toBe(0b001);
  });

  test("a later stamp than the earliest is refused, the same second ties, and after the book's close nothing is taken", async () => {
    const o = await opened("race");
    const t = o.t + 3_600n;
    setTime(o.w.client, t + 100n);
    expectOk(await graduate(o, 0, t));
    expectError(await graduate(o, 1, t + 1n), "TouchNotEarlier");
    expectOk(await graduate(o, 1, t));
    setTime(o.w.client, book(o.w, o.at).closes);
    expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    expect(readCake(o.w, o.at.cake).winners).toBe(0b011);
    const late = await opened("race");
    setTime(late.w.client, late.t + 200n);
    expectOk(await graduate(late, 0, late.t + 100n));
    setTime(late.w.client, book(late.w, late.at).closes);
    expectError(await graduate(late, 1, late.t + 90n), "RecordOutOfWindow");
  });

  test("none graduating by the deadline is the last answer, decided an hour after it", async () => {
    const o = await opened("race");
    setTime(o.w.client, o.deadline + 3_600n);
    expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    expect(readCake(o.w, o.at.cake).winners).toBe(0b100);
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: opens, takes joins, records, resolves, is reviewed, tallied, settled and closed to the last unit`, async () => {
      const o = await opened("race", { usdc });
      const unit = usdc ? 10n * USD : P.SOL;
      const bakers = [await baker(o.w, usdc), await baker(o.w, usdc), await baker(o.w, usdc)];
      for (const [i, b] of bakers.entries()) expectOk(await joinPot(o.w, b, o.at, i, BigInt(i + 1) * unit));
      setTime(o.w.client, o.t + 700n);
      expectOk(await graduate(o, 1, o.t + 600n));
      setTime(o.w.client, book(o.w, o.at).closes);
      expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
      expect(readCake(o.w, o.at.cake).winners).toBe(0b010);
      await closeOut(o.w, o.at, bakers, usdc);
    });
  }
});

describe("new stamps: question 91, the day a curve graduates", () => {
  test("the period of the stamp wins; no stamp by the deadline and its grace is the last answer", async () => {
    const o = await opened("when");
    setTime(o.w.client, o.t + 3n * DAY);
    expectOk(await graduate(o, 0, o.t + 3n * DAY));
    expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    expect(readCake(o.w, o.at.cake).winners).toBe(0b0010);
    const none = await opened("when");
    setTime(none.w.client, none.deadline + 86_400n + 1n);
    expectOk(await send(none.w, [cakeResolveIx(none.at.cake, none.at.pot)]));
    expect(readCake(none.w, none.at.cake).winners).toBe(0b1000);
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: opens, takes joins, records, resolves, is reviewed, tallied, settled and closed to the last unit`, async () => {
      const o = await opened("when", { usdc });
      const unit = usdc ? 10n * USD : P.SOL;
      const bakers = [await baker(o.w, usdc), await baker(o.w, usdc)];
      for (const [i, b] of bakers.entries()) expectOk(await joinPot(o.w, b, o.at, i, BigInt(i + 1) * unit));
      setTime(o.w.client, o.t + DAY + 600n);
      expectOk(await graduate(o, 0, o.t + DAY));
      expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
      expect(readCake(o.w, o.at.cake).winners).toBe(0b0001);
      await closeOut(o.w, o.at, bakers, usdc);
    });
  }
});

describe("new stamps: question 95, how many curves graduate", () => {
  test("the count of stamps recorded falls in its range, decided once every curve is recorded or the grace has passed", async () => {
    const o = await opened("count");
    setTime(o.w.client, o.t + 3_600n);
    expectOk(await graduate(o, 0, o.t + 600n));
    expectOk(await graduate(o, 2, o.t + 700n));
    expectError(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]), "NotResolvableYet");
    setTime(o.w.client, o.deadline + 86_400n + 1n);
    expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    // Two of four: edges {1, 3} put a count of two in the second range.
    expect(readCake(o.w, o.at.cake).winners).toBe(0b010);
  });

  test("ten curves open, and every curve recorded decides without waiting for the grace", async () => {
    const o = await opened("count", { n: 10, edges: [1n, 4n, 8n] });
    expectOk(o.at.sent);
    setTime(o.w.client, o.t + 3_600n);
    for (let i = 0; i < 10; i++) expectOk(await graduate(o, i, o.t + 600n + BigInt(i)));
    expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    expect(readCake(o.w, o.at.cake).winners).toBe(0b1000);
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: opens, takes joins, records, resolves, is reviewed, tallied, settled and closed to the last unit`, async () => {
      const o = await opened("count", { usdc });
      const unit = usdc ? 10n * USD : P.SOL;
      const bakers = [await baker(o.w, usdc), await baker(o.w, usdc), await baker(o.w, usdc)];
      for (const [i, b] of bakers.entries()) expectOk(await joinPot(o.w, b, o.at, i, BigInt(i + 1) * unit));
      setTime(o.w.client, o.t + 3_600n);
      expectOk(await graduate(o, 1, o.t + 600n));
      setTime(o.w.client, o.deadline + 86_400n + 1n);
      expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
      expect(readCake(o.w, o.at.cake).winners).toBe(0b010);
      await closeOut(o.w, o.at, bakers, usdc);
    });
  }
});
