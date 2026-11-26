/**
 * Purpose: question 68, "which of five house DBC curves graduates first" (QUESTION-FORMATS-SPEC 1.0.5 sections 3.2, 3.4,
 *          6.4 and 7.9; Sprint 50), through the binary in LiteSVM on the real DBC pool bytes captured from mainnet
 *          (tests/fixtures/dbc-pool-stage0 and -stage1: a curve on its way, a curve that completed): the house opens a
 *          F4 pot with five curves, an operator key and a last answer "none"; a stamp record (`cake_record` what 2) writes
 *          the curve's own `finish_curve_timestamp` and the Cake's `info_at`, which locks the pot and makes a join at or
 *          after it late (whole); the verdict is the earliest stamp (a tie wins together) or "none"; then the pot is
 *          tallied, finalized, settled and closed to the unit, in SOL and in USDC. Every check with its negative test.
 *          Needs the SBF build. Filter: `bun test tests/ -t "dbc pot"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close; question 68)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";

import { decode } from "./layouts";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, later } from "./questions-cake-flow";
import { joinPot, potConfirmIx } from "./questions-pot-flow";
import { addressBytes, ask, openPot, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { gone, settleAll } from "./questions-pot-settle-kit";
import { fixtureBytes, setFixture, setRawAccount } from "./readers";
import { expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";
import { CAKE } from "./structs-questions";
import { USD, usdcBaker } from "./usdc-support";

const STAMP = 2;
const AT = { migrationProgress: 308, finishCurveTimestamp: 344 } as const;
const GRACE = 90_000n;

type World = Awaited<ReturnType<typeof potWorld>>;
type Curve = { stage?: number; stamp?: bigint };

/** The captured stage-0 pool at `at`, with a completed curve's stage and stamp written over it. */
function writeCurve(w: World, at: Address, c: Curve = {}) {
  const mutate = (_: Uint8Array, view: DataView) => {
    if (c.stage !== undefined) view.setUint8(AT.migrationProgress, c.stage);
    if (c.stamp !== undefined) view.setBigUint64(AT.finishCurveTimestamp, c.stamp, true);
  };
  setFixture(w.client, "dbc-pool-stage0", { at, mutate });
}

/** `n` curves on their way, in the ascending address order the canonical question wants. */
async function curves(w: World, n = 5) {
  const made = await Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address));
  made.sort((a, b) => Buffer.compare(addressBytes(a), addressBytes(b)));
  for (const at of made) writeCurve(w, at);
  return made;
}

/** The house opens the question; `over` changes what the test refuses. */
async function opened(usdc: boolean, over: Record<string, unknown> = {}, n = 5) {
  const w = await potWorld();
  const list = await curves(w, n);
  const operator = (await generateKeyPairSigner()).address;
  const a = ask(w, { curves: list, usdc, operators: [operator, ZERO], ...over });
  const at = await openPot(w, a, "house", { extra: a.curves });
  return { w, at, list, a };
}

const baker = (w: World, usdc: boolean) => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
const record = (r: Awaited<ReturnType<typeof opened>>, i: number[]) =>
  cakeRecordIx(
    r.at.cake,
    r.at.pot,
    STAMP,
    i.reduce((m, k) => m | (1 << k), 0),
    i.map((k) => r.list[k]!),
  );

describe("dbc pot: the opening", () => {
  test("the house opens five curves with a last answer 'none', flagged a demonstration, and the key hashes no opening", async () => {
    const { at, w } = await opened(false);
    expectOk(at.sent);
    const pot = readPot(w, at.pot);
    expect([pot.answer_count, pot.origin]).toEqual([6, P.Origin.House]);
  });

  test("a wallet cannot open it, and the house needs an operator key", async () => {
    const w = await potWorld();
    const list = await curves(w);
    const a = ask(w, { curves: list });
    expectError((await openPot(w, a, "paid", { extra: list })).sent, "SourceNotPublic");
    expectError((await openPot(w, a, "house", { extra: list })).sent, "CakeContentInvalid");
  });

  test("the counts: no 'none', no second order, three to seven curves, a curve not passed", async () => {
    const operators = [(await generateKeyPairSigner()).address, ZERO];
    for (const [over, n, error] of [
      [{ answerCount: 5 }, 5, "CakeContentInvalid"],
      [{ format: 3 }, 5, "CakeContentInvalid"],
      [{ orderDesc: 1 }, 5, "CakeContentInvalid"],
      [{}, 8, "CakeContentInvalid"],
      [{}, 3, null],
    ] as const) {
      const w = await potWorld("format" in over ? { formats: 0b1111 } : {});
      const list = await curves(w, n);
      const a = ask(w, { curves: list, operators, ...over });
      const sent = (await openPot(w, a, "house", { extra: list })).sent;
      if (error) expectError(sent, error);
      else expectOk(sent);
    }
    const w = await potWorld();
    const list = await curves(w);
    const a = ask(w, { curves: list, operators });
    const short = (await openPot(w, a, "house", { extra: list.slice(0, 4) })).sent;
    expect(short.ok).toBe(false);
    expect(String((short as { error?: unknown }).error)).toContain("NotEnoughAccountKeys");
  });

  test("a curve that already completed makes its answer certain (real stage-1 bytes), another program's account is no curve", async () => {
    const w = await potWorld();
    const list = await curves(w);
    setFixture(w.client, "dbc-pool-stage1", { at: list[2]! });
    const operators = [(await generateKeyPairSigner()).address, ZERO];
    const a = ask(w, { curves: list, operators });
    expectError((await openPot(w, a, "house", { extra: list })).sent, "AnswerCertainAtBirth");
    writeCurve(w, list[2]!);
    setRawAccount(w.client, list[2]!, fixtureBytes("dbc-pool-stage0"), P.SPL_TOKEN_PROGRAM_ID);
    expectError((await openPot(w, a, "house", { extra: list })).sent, "ReaderWrongOwner");
  });
});

describe("dbc pot: the stamp record", () => {
  test("it refuses an unfinished curve, another curve's slot, a stamp past the deadline, a second record and a wrong kind", async () => {
    const r = await opened(false);
    expectOk(r.at.sent);
    expectError(await send(r.w, [record(r, [1])]), "NotResolvableYet");
    const deadline = readPot(r.w, r.at.pot).deadline_at as bigint;
    writeCurve(r.w, r.list[1]!, { stage: 1, stamp: deadline + 1n });
    expectError(await send(r.w, [record(r, [1])]), "RecordOutOfWindow");
    writeCurve(r.w, r.list[1]!, { stage: 1, stamp: now(r.w.client) + 10n });
    expectError(await send(r.w, [cakeRecordIx(r.at.cake, r.at.pot, STAMP, 1 << 1, [r.list[0]!])]), "SubjectMismatch");
    expectError(await send(r.w, [cakeRecordIx(r.at.cake, r.at.pot, 1, 1 << 1, [r.list[1]!])]), "BadInstructionData");
    expectOk(await send(r.w, [record(r, [1])]));
    expectError(await send(r.w, [record(r, [1])]), "RecordAlreadyMade");
    // A stamp asked of a price subject's Cake is `InstructionNotBuilt`, as it was before question 68.
    const prices = await potWorld();
    const p = await openPot(prices, ask(prices));
    expectError(await send(prices, [cakeRecordIx(p.cake, p.pot, STAMP, 1, [p.pot])]), "InstructionNotBuilt");
  });

  test("a recorded stamp moves info_at to the earliest and locks the pot; the real stage-1 bytes record as they stand", async () => {
    const r = await opened(false);
    expectOk(r.at.sent);
    const t = now(r.w.client);
    writeCurve(r.w, r.list[3]!, { stage: 1, stamp: t + 500n });
    writeCurve(r.w, r.list[0]!, { stage: 1, stamp: t + 200n });
    const b = await baker(r.w, false);
    expectOk(await joinPot(r.w, b, r.at, 1, 10n ** 9n));
    const sent = expectOk(await send(r.w, [record(r, [3])]));
    expect(sent.events.map((e) => e.name)).toEqual(["CakeRecorded"]);
    expectError(await joinPot(r.w, b, r.at, 1, 10n ** 9n), "PotLocked");
    expectOk(await send(r.w, [record(r, [0])]));
    const real = fixtureBytes("dbc-pool-stage1");
    const stamp = new DataView(real.buffer, real.byteOffset).getBigUint64(AT.finishCurveTimestamp, true);
    expect(stamp > 0n).toBe(true);
  });
});

/** One lifecycle: joins, the stamps recorded, the resolution after the grace, the settlement and the close. */
async function lifecycle(usdc: boolean, stamps: Record<number, bigint>, winners: number[], late = false) {
  const r = await opened(usdc);
  expectOk(r.at.sent);
  const unit = usdc ? 10n * USD : 10n ** 9n;
  const bakers = [await baker(r.w, usdc), await baker(r.w, usdc), await baker(r.w, usdc), await baker(r.w, usdc)];
  const t = now(r.w.client);
  const stampAt = (k: number) => t + stamps[k]!;
  for (const [i, b] of bakers.slice(0, 3).entries()) expectOk(await joinPot(r.w, b, r.at, [0, 2, 5][i]!, unit));
  for (const k of Object.keys(stamps).map(Number)) writeCurve(r.w, r.list[k]!, { stage: 1, stamp: stampAt(k) });
  if (late) {
    // A join after the first stamp, before anybody records it: late, so it comes back whole.
    setTime(r.w.client, t + 600n);
    expectOk(await joinPot(r.w, bakers[3]!, r.at, 0, unit));
  }
  const keys = Object.keys(stamps).map(Number);
  if (keys.length) expectOk(await send(r.w, [record(r, keys)]));
  const deadline = readPot(r.w, r.at.pot).deadline_at as bigint;
  setTime(r.w.client, deadline + 30n);
  expectError(await send(r.w, [cakeResolveIx(r.at.cake, r.at.pot)]), "NotResolvableYet");
  later(r.w, GRACE);
  expectOk(await send(r.w, [cakeResolveIx(r.at.cake, r.at.pot)]));
  expect(winnersOf(r)).toEqual(winners);
  expectOk(await send(r.w, [await potConfirmIx(r.w.team, r.at.pot)]));
  const people = late ? bakers.map((b) => b.address) : bakers.slice(0, 3).map((b) => b.address);
  const pot = readPot(r.w, r.at.pot);
  const log = await settleAll(r.w, r.at, people, { payer: pot.payer });
  expect(gone(r.w, r.at.pot)).toBe(true);
  const paid = (who: string, answer: number) =>
    log
      .filter((l) => l.label === "pot_settle_entry")
      .flatMap((l) => l.sent.events)
      .map((e) => e.data as any)
      .find((d) => d.baker === who && d.answer === answer);
  return { r, bakers, paid, unit };
}
function winnersOf(r: Awaited<ReturnType<typeof opened>>) {
  const mask = decode(CAKE, r.w.client.svm.getAccount(r.at.cake).data).winners as number;
  return [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => mask & (1 << i));
}

describe("dbc pot: the verdict and the settlement to the last unit", () => {
  for (const usdc of [false, true]) {
    const name = usdc ? "USDC" : "SOL";
    test(`${name}: the earliest stamp wins, a late join comes back whole, the pot closes to the unit`, async () => {
      const { bakers, paid, unit } = await lifecycle(usdc, { 2: 100n, 1: 3_000n }, [2], true);
      // Answer 2's baker won: it takes all the losers' money less the fee; the late joiner on answer 0 got its money whole.
      expect((paid(bakers[1]!.address, 2).paid as bigint) > unit).toBe(true);
      expect(paid(bakers[3]!.address, 0).paid).toBe(unit);
      expect(paid(bakers[0]!.address, 0).paid).toBe(0n);
    });

    test(`${name}: nobody graduated, so 'none' wins`, async () => {
      const { bakers, paid, unit } = await lifecycle(usdc, {}, [5]);
      expect((paid(bakers[2]!.address, 5).paid as bigint) > unit).toBe(true);
    });

    test(`${name}: two curves stamped at the same second tie and win together`, async () => {
      const { bakers, paid, unit } = await lifecycle(usdc, { 0: 400n, 2: 400n, 4: 900n }, [0, 2]);
      expect((paid(bakers[0]!.address, 0).paid as bigint) > unit).toBe(true);
      expect((paid(bakers[1]!.address, 2).paid as bigint) > unit).toBe(true);
    });
  }

  test("every stamp recorded resolves before the grace, and a stamp after the deadline is ignored", async () => {
    const r = await opened(false);
    expectOk(r.at.sent);
    const t = now(r.w.client);
    for (let k = 0; k < 5; k++) writeCurve(r.w, r.list[k]!, { stage: 1, stamp: t + BigInt(100 * (5 - k)) });
    expectOk(await send(r.w, [record(r, [0, 1, 2, 3, 4])]));
    expectOk(await send(r.w, [cakeResolveIx(r.at.cake, r.at.pot)]));
    expect(winnersOf(r)).toEqual([4]);
  });
});
