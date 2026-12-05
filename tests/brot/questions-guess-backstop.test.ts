/**
 * Purpose: the guess pot's radius backstop (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 7.2, I27; Sprint 52), through the
 *          binary in LiteSVM, in SOL and in USDC: a pot whose radius is not confirmed 30 days after the question became final (the
 *          one backstop of every pot, `pot_finalize`'s; the fix round dropped the second limit counted from the resolution) is
 *          refused its snapshot one second before and settles as a `Refund` with `MissedWindow` at the limit, whatever the
 *          pass has done (nothing tallied, half tallied, a recount pass half run, a failed pass waiting for its recount), and
 *          every entry comes back whole to the last unit, the pot closing. Needs the SBF build.
 *          Filter: `bun test tests/ -t "guess backstop"`.
 * Version: 0.1.1 (Sprint 52 fix round: the limit counts from `final_at`)
 * Sprint:  52 (the typed guess)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import {
  countAgainIx,
  entriesOfGuess,
  guessOpened,
  place,
  recountIx,
  resolveGuess,
  tallyAll,
} from "./questions-guess-kit";
import { potConfirmIx } from "./questions-pot-flow";
import { E8, readPot, readPotEntry } from "./questions-pot-kit";
import {
  collectFeeIx,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
  shareIx,
} from "./questions-pot-settle-kit";
import { expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { tokenBalance } from "./usdc-kit";
import { ataOf } from "./usdc-kit";
import { USD, usdcBaker } from "./usdc-support";

const LIMIT = 2_592_000n;
const MEASURED = 99n * E8 + E8 / 2n;
const CROWD: [bigint, bigint, number][] = [
  [95n, 3n, 1],
  [98n, 1n, 2],
  [100n, 2n, 1],
  [103n, 1n, 1],
];

type Stage = "untallied" | "half" | "recount" | "between";

async function stage(usdc: boolean, at: Stage) {
  const { w, at: pot } = await guessOpened(usdc);
  const unit = usdc ? 10n * USD : P.SOL;
  const bakers = [];
  for (const _ of CROWD) bakers.push(usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n));
  const held = async (a: string) =>
    usdc
      ? tokenBalance(w, await ataOf(a as never, (w as unknown as { mint: never }).mint))
      : (await import("./setup")).balance(w, a as never);
  const before = await Promise.all(bakers.map((b) => held(b.address)));
  for (const [i, [g, u, joins]] of CROWD.entries())
    for (let j = 0; j < joins; j++) expectOk(await place(w, bakers[i]!, pot, g * E8, u * unit));
  // The claim US$1.50 can be right and is not: the first pass fails.
  expectOk(await resolveGuess(w, pot, MEASURED, 150_000_000n));
  expectOk(await send(w, [await potConfirmIx(w.team, pot.pot)]));
  const entries = await entriesOfGuess(
    w,
    pot,
    bakers.map((b) => b.address),
  );
  if (at === "half") {
    expectOk(await send(w, [await potTallyIx(pot, entries[0]!.entry, entries[0]!.baker, 0, 1)]));
    expectOk(await send(w, [await potTallyIx(pot, entries[1]!.entry, entries[1]!.baker, 0, 1)]));
  } else if (at !== "untallied") {
    await tallyAll(w, pot, entries);
    expect(readPot(w, pot.pot).guess_state).toBe(2);
    if (at === "recount") {
      expectOk(await send(w, [recountIx(pot)]));
      expectOk(await send(w, [await countAgainIx(pot, entries[0]!.entry, entries[0]!.baker)]));
    }
  }
  return { w, at: pot, bakers, entries, before, held };
}

describe("guess backstop", () => {
  for (const usdc of [false, true]) {
    for (const where of ["untallied", "half", "recount", "between"] as const) {
      test(`${usdc ? "USDC" : "SOL"}, ${where}: refused one second before the limit, a Refund with MissedWindow at it, every unit back`, async () => {
        const { w, at, bakers, entries, before, held } = await stage(usdc, where);
        const finalAt = readPot(w, at.pot).final_at as bigint;
        setTime(w.client, finalAt + LIMIT - 1n);
        const tallied = where === "untallied" || where === "half" ? "NotTallied" : "RadiusUnconfirmed";
        expectError(await send(w, [await potFinalizeIx(at)]), tallied);
        setTime(w.client, finalAt + LIMIT);
        expectOk(await send(w, [await potFinalizeIx(at)]));
        const pot = readPot(w, at.pot);
        expect([pot.settle_mode, pot.backstop, pot.void_reason]).toEqual([3, 1, P.VoidReason.MissedWindow]);
        // The joins still open are read for their rent alone; no book moves; then every entry is paid whole.
        for (const e of entries) {
          const stored = readPotEntry(w, e.entry);
          const from = Number(stored.joins_tallied);
          const total = Number(stored.join_count);
          if (from < total) expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, from, total - from)]));
        }
        for (const b of bakers) expectOk(await send(w, [await settleEntryIx(w, at, b.address, 0)]));
        expectOk(await send(w, [await collectFeeIx(w, at)]));
        if (!readPot(w, at.pot).creator_share_settled) expectOk(await send(w, [await shareIx(w, at, pot.creator)]));
        expectOk(await send(w, [await prizeIx(w, at, pot.creator)]));
        expectOk(await send(w, [await potCloseIx(w, at, pot.payer)]));
        for (const a of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, a)).toBe(true);
        // Each baker holds what it held before its first guess.
        const after = await Promise.all(bakers.map((b) => held(b.address)));
        expect(after).toEqual(before);
      });
    }
  }

  test("a recount cannot be started by a pot whose pass is running, a counted entry counts once, and nothing is replaced", async () => {
    const { w, at, entries } = await stage(false, "recount");
    expectError(await send(w, [recountIx(at)]), "RecountNotAllowed");
    expectError(await send(w, [await countAgainIx(at, entries[0]!.entry, entries[0]!.baker)]), "RecountNotAllowed");
    expectOk(await send(w, [await countAgainIx(at, entries[1]!.entry, entries[1]!.baker)]));
    setTime(w.client, (readPot(w, at.pot).final_at as bigint) + 5n);
  });
});
