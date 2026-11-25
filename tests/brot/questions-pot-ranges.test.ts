/**
 * Purpose: F5 on a Pyth price, question 71 "where SOL closes on a date, in ranges" (QUESTION-FORMATS-SPEC 1.0.5 sections
 *          6.0, 6.5 and 7.2; Sprint 50), through the binary in LiteSVM, in SOL and in USDC: the opening's live price
 *          account and its birth checks (the feed's own account, every bound within the tenfold: no range impossible),
 *          the exponent written at birth, no baseline, the measure at the deadline, **a range includes its lower bound and
 *          excludes its upper one** (each bound pinned from both sides), the voids, and the pot taken to its close with
 *          every unit at a named payee. Needs the SBF build. Filter: `bun test tests/ -t "pot ranges"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { joinPot, potConfirmIx } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { entriesOf, gone, settleAll, total } from "./questions-pot-settle-kit";
import { expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { tokenBalance } from "./usdc-kit";
import { USD, usdcBaker } from "./usdc-support";

/** Three bounds, four ranges: below US$60, 60 to 120, 120 to 240, 240 and above. */
const BOUNDS = [60n * E8, 120n * E8, 240n * E8];

async function opened(usdc: boolean, bounds = BOUNDS, over: { live?: boolean; account?: string; epoch?: bigint } = {}) {
  const w = await potWorld({ formats: 0b1111 });
  const a = ask(w, {
    usdc,
    feeds: ["SOL"],
    format: PotFormat.Ranges,
    answerCount: bounds.length + 1,
    values: bounds,
    ...(over.epoch ? { epochStart: over.epoch, epochEnd: over.epoch + 1n } : {}),
  });
  const at = await openPot(
    w,
    a,
    "paid",
    over.live === false ? {} : { extra: [(over.account as typeof P.SOL_USD_ACCOUNT) ?? P.SOL_USD_ACCOUNT] },
  );
  return { w, at };
}

/** Records the measure of the one subject at the deadline, resolves, and returns the Cake. */
async function resolveAt(
  w: Awaited<ReturnType<typeof opened>>["w"],
  at: Awaited<ReturnType<typeof opened>>["at"],
  price: bigint,
  gap?: bigint,
) {
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  const proofs = await proofsAt(w, minuteOf(readPot(w, at.pot).deadline_at as bigint), [[FIXTURE.SOL, price]], gap);
  expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b1, proofs)]));
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  return readCake(w, at.cake);
}

describe("pot ranges", () => {
  test("a range includes its lower bound and excludes its upper one: each bound from both sides", async () => {
    const cases: [bigint, number][] = [
      [BOUNDS[0]! - 1n, 0b0001],
      [BOUNDS[0]!, 0b0010],
      [BOUNDS[1]! - 1n, 0b0010],
      [BOUNDS[1]!, 0b0100],
      [BOUNDS[2]! - 1n, 0b0100],
      [BOUNDS[2]!, 0b1000],
    ];
    for (const [price, winners] of cases) {
      const { w, at } = await opened(false);
      expectOk(await joinPot(w, await fundedWallet(w, 100n), at, 1, P.SOL));
      const cake = await resolveAt(w, at, price);
      expect([price, cake.winners]).toEqual([price, winners]);
    }
  });

  test("the opening reads the feed's own live account, writes its exponent, and decides no answer", async () => {
    const { w, at } = await opened(false);
    const cake = readCake(w, at.cake);
    expect([cake.format, cake.subject_count, cake.answer_count, cake.recorded]).toEqual([PotFormat.Ranges, 1, 4, 0]);
    expect(cake.records[0].exponent).toBe(-8);
    // No live account, or another account in its place, is refused; so is a bound no price near this one reaches.
    const none = await opened(false, BOUNDS, { live: false });
    expect(none.at.sent.ok === false && none.at.sent.error.includes("NotEnoughAccountKeys")).toBe(true);
    expectError((await opened(false, BOUNDS, { account: P.SYSTEM_PROGRAM_ID })).at.sent, "MetricAccountMismatch");
    expectError((await opened(false, BOUNDS, { epoch: 5n })).at.sent, "CakeContentInvalid");
    const far = await opened(false, [1n, 120n * E8, 240n * E8]);
    expectError(far.at.sent, "AnswerImpossibleAtBirth");
    for (const bad of [
      [120n * E8, 60n * E8],
      [60n * E8, 60n * E8],
      [0n, 60n * E8],
    ]) {
      expectError((await opened(false, bad)).at.sent, "CakeContentInvalid");
    }
  });

  test("a level format records no baseline; a stale measure voids as the house's failure", async () => {
    const { w, at } = await opened(false);
    const proofs = await proofsAt(w, minuteOf(readPot(w, at.pot).opens_at as bigint), [[FIXTURE.SOL, 100n * E8]]);
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 0, 0b1, proofs)]), "BadInstructionData");
    expectOk(await joinPot(w, await fundedWallet(w, 100n), at, 1, P.SOL));
    const cake = await resolveAt(w, at, 100n * E8, 61n);
    expect([cake.state, cake.void_reason]).toEqual([2, P.VoidReason.StaleFeed]);
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: opens, takes joins on every range, records, resolves, is tallied, settled and closed to the last unit`, async () => {
      const { w, at } = await opened(usdc);
      const unit = usdc ? 10n * USD : P.SOL;
      const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
      const bakers = [await baker(), await baker(), await baker(), await baker()];
      const wallets = [w.creator.address, ...bakers.map((b) => b.address)];
      for (const [i, b] of bakers.entries()) expectOk(await joinPot(w, b, at, i, BigInt(i + 1) * unit));
      // From the joins on: every account the pot holds, its entries and its joins, and every wallet.
      const held = [at.pot, at.vault, at.cake, at.question];
      for (const e of await entriesOf(
        w,
        at,
        bakers.map((b) => b.address),
      ))
        held.push(e.entry, await P.potJoinPda(e.entry, 0));
      await resolveAt(w, at, 100n * E8);
      expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
      if (usdc) held.push(at.tokenVault);
      const mid = await total(w, wallets, held, usdc);
      const inVault = usdc ? tokenBalance(w, at.tokenVault) : 0n;
      await settleAll(w, at, wallets.slice(1), { payer: w.creator.address });
      for (const a of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, a)).toBe(true);
      if (usdc) expect(gone(w, at.tokenVault)).toBe(true);
      expect(await total(w, wallets, [], usdc)).toEqual({ sol: mid.sol, units: mid.units + inVault });
    });
  }
});
