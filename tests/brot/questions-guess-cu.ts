/**
 * Purpose: a world brought to each instruction of the typed guess that section 13 budgets (Sprint 52): a guess's `pot_join`, a
 *          `pot_tally` page that counts the last entry (the verdict taken), `pot_finalize`, `cake_resolve` and
 *          `pot_guess_recount`; shared by ./questions-guess-cu.test.ts and scripts/measure-cu.ts.
 * Version: 0.1.2 (Sprint 53, the train: the counting page's rows moved to ./questions-guess-cu-rows.ts; 0.1.1)
 * Sprint:  52 (the typed guess)
 */
import type { Instruction } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { COUNTING_BRANCHES, countingPage, DEAREST, MEASURED } from "./questions-guess-cu-rows";
import { entriesOfGuess, guessOpened, place, recountIx, resolveGuess, tallyAll } from "./questions-guess-kit";
import { potConfirmIx, potJoinIx } from "./questions-pot-flow";
import { E8, FIXTURE, readPot } from "./questions-pot-kit";
import { potFinalizeIx } from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime, type World } from "./setup";

export { COUNTING_BRANCHES, countingPage, DEAREST };
type Make = () => Promise<{ w: World; ix: Instruction }>;

/** Three guessers, resolved with `claim`, confirmed; the entries read when `read`. */
export async function crowd(claim: bigint, read: boolean) {
  const { w, at } = await guessOpened(false);
  const bakers = [];
  for (const [g, u] of [
    [95n, 3n],
    [100n, 2n],
    [103n, 1n],
  ] as const) {
    const b = await fundedWallet(w, 1_000n);
    expectOk(await place(w, b, at, g * E8, u * P.SOL));
    bakers.push(b);
  }
  expectOk(await resolveGuess(w, at, MEASURED, claim));
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  const entries = await entriesOfGuess(
    w,
    at,
    bakers.map((b) => b.address),
  );
  if (read) await tallyAll(w, at, entries);
  return { w, at, entries };
}

/** The counting page's name, the one budget line the guess has of its own (./questions-guess-cu.test.ts). */
export const COUNTING_PAGE = "guess pot_tally (a page that counts the last entry and takes the verdict)";

export const GUESS_CU: Record<string, Make> = {
  "guess pot_join": async () => {
    const { w, at } = await guessOpened(false);
    return { w, ix: await potJoinIx(w, await fundedWallet(w, 100n), at, 0, P.SOL, { guess: 100n * E8 }) };
  },
  [COUNTING_PAGE]: async () => {
    const { w, ix } = await countingPage(DEAREST);
    return { w, ix };
  },
  "guess pot_finalize": async () => {
    const { w, at } = await crowd(50_000_000n, true);
    return { w, ix: await potFinalizeIx(at) };
  },
  "guess cake_resolve": async () => {
    const { w, at } = await guessOpened(false);
    expectOk(await place(w, await fundedWallet(w, 100n), at, 100n * E8, P.SOL));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    const proofs = await proofsAt(w, minuteOf(readPot(w, at.pot).deadline_at as bigint), [[FIXTURE.SOL, MEASURED]]);
    expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b1, proofs)]));
    return { w, ix: cakeResolveIx(at.cake, at.pot, 50_000_000n) };
  },
  "guess pot_guess_recount": async () => {
    const { w, at } = await crowd(150_000_000n, true);
    return { w, ix: recountIx(at) };
  },
};
