/**
 * Purpose: a world brought to each instruction of the typed guess that section 13 budgets (Sprint 52): a guess's `pot_join`, a
 *          `pot_tally` page that counts the last entry (the verdict taken), `pot_finalize`, `cake_resolve` and
 *          `pot_guess_recount`; shared by ./questions-guess-cu.test.ts and scripts/measure-cu.ts.
 * Version: 0.1.1 (Sprint 53, the train: the four branches again with Turbo on the entry counted last; 0.1.0)
 * Sprint:  52 (the typed guess)
 */
import type { Instruction } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { entriesOfGuess, guessOpened, place, recountIx, resolveGuess, tallyAll } from "./questions-guess-kit";
import { joinPot, potConfirmIx, potJoinIx } from "./questions-pot-flow";
import { E8, FIXTURE, readPot, readPotEntry } from "./questions-pot-kit";
import { potFinalizeIx, potTallyIx } from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime, type World } from "./setup";

const MEASURED = 99n * E8 + E8 / 2n;
const HALF = E8 / 2n; // 0.5, the nearest distance
const FAR = 150n * E8 - MEASURED; // 50.5, the farthest distance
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

/**
 * The four ways the last page of a pass ends (Sprint 53 fix round, red team M2): the entry counted last sits at `crowd[0]`, `claim`
 * is the caller's and the program's median is the grid's; `after` is what the pot must show once the page has run, so the test
 * measures the branch it names (`state`, `flags` & 6, the entry's flags & 12).
 */
const BASE_BRANCHES = [
  {
    name: "(a) a right claim, the entry outside it and inside the median: one verdict, one radius's sums",
    crowd: [
      [95n, 3n],
      [100n, 2n],
      [103n, 1n],
    ] as [bigint, bigint][],
    claim: HALF,
    after: { state: 3, flags: 2, entry: 8 },
  },
  {
    name: "(b) a right claim, the entry within both radii: one verdict, both radii's sums",
    crowd: [
      [100n, 2n],
      [95n, 3n],
      [103n, 1n],
    ] as [bigint, bigint][],
    claim: HALF,
    after: { state: 3, flags: 2, entry: 12 },
  },
  {
    name: "(c) a wrong claim and a wrong median, the entry within both: two verdicts, the bracket moved twice",
    crowd: [
      [100n, 2n],
      [95n, 3n],
      [103n, 1n],
    ] as [bigint, bigint][],
    claim: FAR,
    after: { state: 2, flags: 2, entry: 12 },
  },
  {
    name: "(d) a wrong claim, the median confirms and its sums are copied, the entry within both",
    crowd: [
      [125n, 3n],
      [130n, 2n],
      [135n, 1n],
    ] as [bigint, bigint][],
    claim: FAR,
    after: { state: 3, flags: 6, entry: 12 },
  },
];

/**
 * The same four with Turbo on the entry counted last (the train's fix, red team M1 of Sprint 53, decision D28): such an entry also adds
 * the Turbo sums, which the saving the fix round kept does not skip, so these pages are the dearest; the worst is (c) with Turbo.
 * Each row asserts its branch as the plain ones do.
 */
export const COUNTING_BRANCHES = [
  ...BASE_BRANCHES.map((b) => ({ ...b, turbo: false })),
  ...BASE_BRANCHES.map((b) => ({ ...b, name: `${b.name}, with Turbo on that entry`, turbo: true })),
];

/** A world one page short of the end of a pass: every entry but `crowd[0]` tallied, and that entry's page is the instruction. */
export async function countingPage(branch: (typeof COUNTING_BRANCHES)[number]) {
  const { w, at } = await guessOpened(false);
  const bakers = [];
  for (const [i, [g, u]] of branch.crowd.entries()) {
    const b = await fundedWallet(w, 1_000n);
    const amount = u * P.SOL;
    expectOk(
      await joinPot(w, b, at, 0, amount, { guess: g * E8, ...(branch.turbo && i === 0 ? { turbo: amount } : {}) }),
    );
    bakers.push(b);
  }
  expectOk(await resolveGuess(w, at, MEASURED, branch.claim));
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  const entries = await entriesOfGuess(
    w,
    at,
    bakers.map((b) => b.address),
  );
  for (const e of entries.slice(1)) expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, 1)]));
  const last = entries[0]!;
  return { w, at, entry: last.entry, ix: await potTallyIx(at, last.entry, last.baker, 0, 1) };
}

export const GUESS_CU: Record<string, Make> = {
  "guess pot_join": async () => {
    const { w, at } = await guessOpened(false);
    return { w, ix: await potJoinIx(w, await fundedWallet(w, 100n), at, 0, P.SOL, { guess: 100n * E8 }) };
  },
  [COUNTING_PAGE]: async () => {
    const { w, ix } = await countingPage(COUNTING_BRANCHES[0]!);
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
