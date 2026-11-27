/**
 * Purpose: what Sprint 52's typed guess left to its second pass (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1, 6.7 and 7.8; part B): the
 *          stage-1 re-read of a guess Cake that matches (the measure re-proved after the 24 hours, then the question is final and the
 *          radius passes run and the pot closes to the last unit), the void paths (a team void in the review, a contest and the
 *          admin's void at stage 2: every baker back to the unit, the passes never run), and the pause walk of the guess's joins
 *          (a join and a voucher's join stop, the records, the resolution, the passes, the snapshot and the settlement do not). In SOL
 *          and in USDC. Needs the SBF build. Filter: `bun test tests/ -t "guess review"`.
 * Version: 0.1.0
 * Sprint:  52 (the typed guess; part B)
 */
import { describe, expect, test } from "bun:test";

import { buildPauseEntries } from "@brot/sdk/tx";

import * as P from "./program";
import { proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import {
  entriesOfGuess,
  GRID,
  guessOpened,
  place,
  recountIx,
  resolveGuess,
  tallyAll,
  untilConfirmed,
} from "./questions-guess-kit";
import { purse } from "./questions-new-kit";
import { potConfirmIx, potContestIx, potDecideIx, potRereadIx, potVoucherJoinIx } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, readPot } from "./questions-pot-kit";
import { potFinalizeIx, settleAll, total } from "./questions-pot-settle-kit";
import { expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { USD, usdcBaker } from "./usdc-support";
import { load } from "./vouchers";

const MEASURED = 99n * E8 + E8 / 2n;
const RIGHT = E8 / 2n;
const CROWD: [bigint, bigint][] = [
  [95n, 3n],
  [98n, 1n],
  [100n, 2n],
  [100n, 2n],
  [103n, 1n],
  [120n, 5n],
];

/** A guess pot with the crowd's guesses placed, resolved with `claim`; what each wallet held before the opening is kept. */
async function resolved(usdc: boolean, claim = RIGHT, gap?: bigint) {
  const o = await guessOpened(usdc);
  const { w, at } = o;
  const unit = usdc ? 10n * USD : P.SOL;
  const bakers = [];
  for (let i = 0; i < CROWD.length; i++) {
    const b = usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n);
    bakers.push(b);
  }
  const start = await Promise.all(bakers.map((b) => purse(w, usdc, b.address)));
  for (const [i, [g, u]] of CROWD.entries()) expectOk(await place(w, bakers[i]!, at, g * E8, u * unit));
  expectOk(await resolveGuess(w, at, MEASURED, claim, gap));
  const entries = await entriesOfGuess(
    w,
    at,
    bakers.map((b) => b.address),
  );
  return { w, at, bakers, entries, start, unit };
}

describe("guess review", () => {
  for (const usdc of [false, true]) {
    const label = usdc ? "USDC" : "SOL";

    test(`${label}: a re-read that matches ends the contest, the question is final, the passes run and the pot closes to the last unit`, async () => {
      const { w, at, bakers, entries } = await resolved(usdc, 0n);
      expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
      const pot = readPot(w, at.pot);
      // The measure re-proved at the deadline equals the record: one page, waiting for the timelock.
      const proofs = await proofsAt(w, pot.deadline_at as bigint, [[FIXTURE.SOL, MEASURED]]);
      expectError(await send(w, [await potRereadIx(at, proofs)]), "RereadBeforeTimelock");
      setTime(w.client, pot.contest_stage_ends_at as bigint);
      expectOk(await send(w, [await potRereadIx(at, proofs)]));
      expect(readPot(w, at.pot).stage_one_result).toBe(1);
      // The question is final: tally every entry (counting it into the first pass), the recounts, the snapshot, the settlement.
      await tallyAll(w, at, entries);
      const passes = await untilConfirmed(w, at, entries);
      expect(passes > 0).toBe(true);
      expect(readPot(w, at.pot).guess_state).toBe(3);
      expectOk(await send(w, [await potFinalizeIx(at)]));
      const wallets = [w.creator.address, ...bakers.map((b) => b.address)];
      const held = [at.pot, at.vault, at.cake, at.question, ...entries.map((e) => e.entry)];
      if (usdc) held.push(at.tokenVault);
      const mid = await total(w, wallets, held, usdc);
      await settleAll(
        w,
        at,
        bakers.map((b) => b.address),
        { payer: readPot(w, at.pot).payer, finalized: true },
      );
      const after = await total(w, wallets, [], usdc);
      expect(after.sol).toBe(mid.sol);
      // The pot's token vault left its USDC to the wallets and the fee vault: nothing is created.
      expect(after.units >= mid.units).toBe(true);
    });

    for (const how of [
      "the measure is published late (StaleFeed) and the team confirms the void",
      "a contest and the admin's void at stage 2",
    ] as const) {
      test(`${label}: ${how}: the passes never run, every baker is back to the unit`, async () => {
        const { w, at, bakers, entries, start } = await resolved(
          usdc,
          RIGHT,
          how.startsWith("the measure") ? 61n : undefined,
        );
        if (how.startsWith("the measure")) {
          expect(readCake(w, at.cake).void_reason).toBe(P.VoidReason.StaleFeed);
          expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
        } else {
          expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
          expectOk(await send(w, [await potRereadIx(at, [])]));
          expectOk(
            await send(w, [await potDecideIx(w.admin, at.pot, P.ContestDecision.Void, P.VoidReason.MissedWindow)]),
          );
        }
        // A void has no radius: the tally reads the joins and counts no pass, the recount is refused, the snapshot is a refund.
        await tallyAll(w, at, entries);
        const pot = readPot(w, at.pot);
        expect(pot.guess.entries_passed).toBe(0);
        expect(pot.guess_state === 0 || pot.guess_state === 1).toBe(true);
        expectError(await send(w, [recountIx(at)]), "RecountNotAllowed");
        await settleAll(
          w,
          at,
          bakers.map((b) => b.address),
          { payer: pot.payer, finalized: false, tally: "never" },
        );
        const back = await Promise.all(bakers.map((b) => purse(w, usdc, b.address)));
        expect(back).toEqual(start);
      });
    }
  }

  test("the pause walk: a guess join and a voucher's join stop; the records, the resolution, the passes, the snapshot and the settlement do not", async () => {
    const { w, at } = await guessOpened(false);
    const baker = await fundedWallet(w, 1_000n);
    expectOk(await place(w, baker, at, 100n * E8, P.SOL));
    const voucher = await fundedWallet(w, 1_000n);
    expectOk(await load(w, w.voucherAuthority, voucher.address, P.SOL));
    expectOk(await send(w, [await buildPauseEntries({ teamMember: w.team })]));
    expectError(await place(w, baker, at, 100n * E8, P.SOL), "JoinWhilePaused");
    expectError(await place(w, await fundedWallet(w, 10n), at, 101n * E8, P.SOL), "JoinWhilePaused");
    expectError(
      await send(w, [await potVoucherJoinIx(w, voucher, at, 0, w.voucherAuthority.address, { guess: 99n * E8 })]),
      "JoinWhilePaused",
    );
    const later = ask(w, {
      feeds: ["SOL"],
      format: PotFormat.Guess,
      answerCount: 0,
      values: [GRID.min, GRID.max, GRID.step],
      deadlineAt: ask(w).deadlineAt + 300n,
    });
    expectError((await openPot(w, later, "paid", { extra: [P.SOL_USD_ACCOUNT] })).sent, "OpenWhilePaused");
    // Everything else goes on while paused.
    expectOk(await resolveGuess(w, at, MEASURED, 0n));
    const entries = await entriesOfGuess(w, at, [baker.address]);
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    await tallyAll(w, at, entries);
    await untilConfirmed(w, at, entries);
    expectOk(await send(w, [await potFinalizeIx(at)]));
    await settleAll(w, at, [baker.address], { payer: readPot(w, at.pot).payer, finalized: true });
  });
});
