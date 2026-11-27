/**
 * Purpose: the slot matrix's baseline for the guess pot's recount (Sprint 52, QUESTION-FORMATS-SPEC 1.0.5 section 6.7),
 *          spread into slot-matrix-fixtures.ts's table: a guess pot whose first pass, at a claimed radius that is wrong but
 *          can be right, is complete and failed, so the recount is accepted.
 * Version: 0.1.0
 * Sprint:  52 (the typed guess)
 */
import type { Instruction } from "@solana/kit";

import { E8 } from "./questions-pot-kit";
import { entriesOfGuess, guessOpened, place, recountIx, resolveGuess, tallyAll } from "./questions-guess-kit";
import { potConfirmIx } from "./questions-pot-flow";
import { expectOk, fundedWallet, send, type World } from "./setup";
import * as P from "./program";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_52: Record<string, () => Promise<Baseline>> = {
  PotGuessRecount: async () => {
    const { w, at } = await guessOpened(false);
    const bakers = [];
    for (const [guess, units] of [
      [95n, 3n],
      [100n, 2n],
      [103n, 1n],
    ] as const) {
      const b = await fundedWallet(w, 1_000n);
      expectOk(await place(w, b, at, guess * E8, units * P.SOL));
      bakers.push(b);
    }
    // US$99.50 measured, the claim US$1.50: the band is full at US$0.50, so the first pass says "too large".
    expectOk(await resolveGuess(w, at, 99n * E8 + E8 / 2n, 150_000_000n));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    await tallyAll(
      w,
      at,
      await entriesOfGuess(
        w,
        at,
        bakers.map((b) => b.address),
      ),
    );
    return { w, ix: recountIx(at) };
  },
};
