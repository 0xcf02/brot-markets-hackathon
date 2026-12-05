/**
 * Purpose: Sprint 52's fix round on the typed guess (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 7.2), through the binary in
 *          LiteSVM: (1) the red team's M1, ported from its proof P3: the radius backstop counts from the moment the question is
 *          FINAL, the only moment a pass can start, so a pot with the right claimed radius under a 30-day review window (or a
 *          contest that ends on day 30) is tallied, confirmed and PAID, not refunded; (2) its L1, a negative claimed radius is
 *          refused and the Cake stays open; (3) the coordinator's M1, a guess whose measured price is at or below zero is a
 *          technical failure: `StaleFeed`, everything back to the unit, the opening fee included, in SOL and in USDC; (4) a guess
 *          pot with no entry needs no pass. Needs the SBF build. Filter: `bun test tests/ -t "guess fix round"`.
 * Version: 0.1.0
 * Sprint:  52 (the typed guess; fix round)
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_SCHEDULE } from "./config-defaults";
import { setScheduleIx } from "./instructions";
import * as P from "./program";
import { cakeResolveIx } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import {
  entriesOfGuess,
  GRID,
  guessOpened,
  place,
  resolveGuess,
  tallyAll,
  untilConfirmed,
} from "./questions-guess-kit";
import { closeOut, purse } from "./questions-new-kit";
import { potConfirmIx, potContestIx, potDecideIx, potRereadIx } from "./questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot, readPotEntry } from "./questions-pot-kit";
import { potFinalizeIx, potTallyIx, settleAll, settleEntryIx } from "./questions-pot-settle-kit";
import { balance, expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { feeVaultTokenPda, tokenBalance } from "./usdc-kit";
import { USD, usdcBaker } from "./usdc-support";

const DAYS_30 = 2_592_000n;
const MEASURED = 99n * E8 + E8 / 2n; // US$99.50
const NEAR = 100n * E8; // distance US$0.50: with 20% of the weighted stake it is the whole band
const FAR = 120n * E8;
const FORMATS = 0b1_0000_1111;

const stages = (a: number, b: number) => ({ contest_stage1_secs: a, contest_stage2_secs: b });

/** A guess pot under a schedule whose review window is `review` seconds and whose contest stages are `s`. */
async function opened(
  review: number,
  s = stages(DEFAULT_SCHEDULE.contest_stage1_secs, DEFAULT_SCHEDULE.contest_stage2_secs),
) {
  const w = await potWorld({ formats: FORMATS });
  const schedule = { ...DEFAULT_SCHEDULE, review_min_secs: review, review_max_secs: review, ...s };
  expectOk(await send(w, [await setScheduleIx(w.admin, schedule)]));
  const a = ask(w, {
    feeds: ["SOL"],
    format: PotFormat.Guess,
    answerCount: 0,
    values: [GRID.min, GRID.max, GRID.step],
  });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  return { w, at };
}
type Opened = Awaited<ReturnType<typeof opened>>;

/** Two guesses, the near one the band, the right radius claimed; the pot is in review. */
async function claimed(o: Opened) {
  const { w, at } = o;
  const winner = await fundedWallet(w, 1_000n);
  const loser = await fundedWallet(w, 1_000n);
  const before = [balance(w, winner.address), balance(w, loser.address)];
  expectOk(await place(w, winner, at, NEAR, 2n * P.SOL));
  expectOk(await place(w, loser, at, FAR, 8n * P.SOL));
  expectOk(await resolveGuess(w, at, MEASURED, E8 / 2n));
  const entries = await entriesOfGuess(w, at, [winner.address, loser.address]);
  return { winner, loser, before, entries, resolvedAt: readPot(w, at.pot).resolved_at as bigint };
}

/** The pot is final: the passes, the snapshot and the settlement; the right guess ends ahead, the wrong one behind. */
async function pays(o: Opened, c: Awaited<ReturnType<typeof claimed>>) {
  const { w, at } = o;
  await tallyAll(w, at, c.entries);
  await untilConfirmed(w, at, c.entries);
  expect(readPot(w, at.pot).guess_state).toBe(3);
  expectOk(await send(w, [await potFinalizeIx(at)]));
  const pot = readPot(w, at.pot);
  expect([pot.backstop, pot.void_reason]).toEqual([0, 0]);
  for (const b of [c.winner, c.loser]) expectOk(await send(w, [await settleEntryIx(w, at, b.address, 0)]));
  const after = [balance(w, c.winner.address), balance(w, c.loser.address)];
  expect(after[0]! > c.before[0]!).toBe(true);
  expect(after[1]! < c.before[1]!).toBe(true);
}

/** A guess pot's world, the wallets that will hold money and what they hold before the pot opens. */
async function failing(usdc: boolean) {
  const w = await potWorld({ formats: FORMATS });
  const bakers = [];
  for (const _ of [0, 1]) bakers.push(usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n));
  const wallets = [w.creator, ...bakers];
  const fee = async () => (usdc ? tokenBalance(w, await feeVaultTokenPda(w.mint)) : 0n);
  const before = await Promise.all(wallets.map((x) => purse(w, usdc, x.address)));
  const feeBefore = await fee();
  const a = ask(w, {
    usdc,
    feeds: ["SOL"],
    format: PotFormat.Guess,
    answerCount: 0,
    values: [GRID.min, GRID.max, GRID.step],
  });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  return { w, at, bakers, wallets, before, feeBefore, fee };
}

describe("guess fix round", () => {
  test("M1: a 30-day review window: no pass can start before the question is final, and the right claim is then PAID, not refunded", async () => {
    const o = await opened(2_592_000);
    const c = await claimed(o);
    const { w, at } = o;
    expect((readPot(w, at.pot).review_ends_at as bigint) - c.resolvedAt).toBe(DAYS_30);
    setTime(w.client, c.resolvedAt + DAYS_30 - 1n);
    expectError(await send(w, [await potFinalizeIx(at)]), "PotNotFinal");
    // At the second it is final (the red team's refund came here): the passes can start now, and the pot pays.
    setTime(w.client, c.resolvedAt + DAYS_30);
    expectError(await send(w, [await potFinalizeIx(at)]), "NotTallied");
    await pays(o, c);
  }, 120_000);

  test("M1: the default 12-hour window pays the same way (the control)", async () => {
    const o = await opened(43_200);
    const c = await claimed(o);
    setTime(o.w.client, c.resolvedAt + 43_200n);
    await pays(o, c);
  }, 120_000);

  test("M1: a contest under stages of 15 days, the admin confirming on day 30: the pot is paid", async () => {
    const o = await opened(43_200, stages(1_296_000, 1_296_000));
    const c = await claimed(o);
    const { w, at } = o;
    setTime(w.client, c.resolvedAt + 43_000n);
    expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
    setTime(w.client, c.resolvedAt + 43_000n + 1_296_000n);
    expectOk(await send(w, [await potRereadIx(at, [])]));
    expect(readPot(w, at.pot).contest_state).toBe(2);
    setTime(w.client, c.resolvedAt + DAYS_30);
    expectOk(await send(w, [await potDecideIx(w.admin, at.pot, P.ContestDecision.Confirm)]));
    expect(readPot(w, at.pot).final_at).toBe(c.resolvedAt + DAYS_30);
    await pays(o, c);
  }, 120_000);

  test("M1: the one backstop, 30 days after the question is final, still refunds a pot whose radius nobody confirmed", async () => {
    const o = await opened(43_200);
    const c = await claimed(o);
    const { w, at } = o;
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const final = readPot(w, at.pot).final_at as bigint;
    setTime(w.client, final + DAYS_30 - 1n);
    expectError(await send(w, [await potFinalizeIx(at)]), "NotTallied");
    setTime(w.client, final + DAYS_30);
    expectOk(await send(w, [await potFinalizeIx(at)]));
    const pot = readPot(w, at.pot);
    expect([pot.settle_mode, pot.backstop, pot.void_reason]).toEqual([3, 1, P.VoidReason.MissedWindow]);
    // The joins still open are read for their rent alone; then every entry is paid whole.
    for (const e of c.entries) {
      const stored = readPotEntry(w, e.entry);
      expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, Number(stored.join_count))]));
    }
    await settleAll(w, at, [c.winner.address, c.loser.address], { payer: pot.payer, finalized: true });
    expect([balance(w, c.winner.address), balance(w, c.loser.address)]).toEqual(c.before);
  }, 120_000);

  test("L1: a negative claimed radius is refused, nothing is written, and the Cake still resolves on a valid claim", async () => {
    const { w, at } = await guessOpened(false);
    const baker = await fundedWallet(w, 1_000n);
    expectOk(await place(w, baker, at, NEAR, P.SOL));
    expectError(await resolveGuess(w, at, MEASURED, -1n), "BadInstructionData");
    for (const claim of [-E8, -(2n ** 100n), -(2n ** 127n)])
      expectError(await send(w, [cakeResolveIx(at.cake, at.pot, claim)]), "BadInstructionData");
    const cake = readCake(w, at.cake);
    expect([cake.state, cake.radius]).toEqual([0, 0n]);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 0n)]));
    expect([readCake(w, at.cake).state, readCake(w, at.cake).radius]).toEqual([1, 0n]);
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: a measured price at or below zero is a technical failure (StaleFeed): everything back to the unit, the opening fee included`, async () => {
      for (const measure of [0n, -E8]) {
        const o = await failing(usdc);
        const { w, at, bakers } = o;
        const unit = usdc ? 10n * USD : P.SOL;
        expectOk(await place(w, bakers[0]!, at, NEAR, 2n * unit));
        expectOk(await place(w, bakers[1]!, at, FAR, unit));
        expectOk(await resolveGuess(w, at, measure, 0n));
        const cake = readCake(w, at.cake);
        expect([cake.state, cake.void_reason, cake.winners]).toEqual([2, P.VoidReason.StaleFeed, 0]);
        await closeOut(w, at, bakers, usdc);
        const after = await Promise.all(o.wallets.map((x) => purse(w, usdc, x.address)));
        expect(after).toEqual(o.before);
        expect(await o.fee()).toBe(o.feeBefore);
      }
    });
  }

  test("a guess pot with no entry needs no pass: resolved, final, settled and closed to the unit", async () => {
    const { w, at } = await guessOpened(false);
    expectOk(await resolveGuess(w, at, MEASURED, 0n));
    expect(readPot(w, at.pot).entry_count).toBe(0);
    await closeOut(w, at, [], false);
  });
});
