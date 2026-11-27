/**
 * Purpose: what the LiteSVM tests of the typed guess share (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 7.2; Sprint 52,
 *          F7, question 79 "guess SOL's close on a date"): a guess pot opened on SOL's feed with a grid, its joins at a
 *          chosen time, its measure and resolution with a claimed radius, the tally of every entry in a pass (and the
 *          recount's passes), and the sort the radius is checked against (rule (a), the band on weighted stake, written
 *          here apart from the program's `math/pot_guess.rs`). Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  52 (the typed guess)
 */
import type { Address, Instruction, KeyPairSigner } from "@solana/kit";

import { data, eventSlots, ix, ro, rw } from "./instructions";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { entryOf, joinPot, potConfirmIx } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, potWorld, readPot, readPotEntry, type PotAt } from "./questions-pot-kit";
import { potFinalizeIx, potTallyIx, settleEntryIx } from "./questions-pot-settle-kit";
import { expectOk, send, setTime, type World } from "./setup";
import type { UsdcWorld } from "./usdc-support";

/** SOL from US$50 to US$150 in steps of US$1: 101 points; the feed's exponent is -8. */
export const GRID = { min: 50n * E8, max: 150n * E8, step: E8 };

/** The pot of question 79 on `grid`, opened by a wallet. */
export async function guessOpened(usdc: boolean, grid = GRID, over: { live?: boolean } = {}) {
  const w = await potWorld({ formats: 0b1_0000_1111 });
  const a = ask(w, {
    usdc,
    feeds: ["SOL"],
    format: PotFormat.Guess,
    answerCount: 0,
    values: [grid.min, grid.max, grid.step],
  });
  const at = await openPot(w, a, "paid", over.live === false ? {} : { extra: [P.SOL_USD_ACCOUNT] });
  return { w, at };
}
export type GuessWorld = Awaited<ReturnType<typeof guessOpened>>["w"];

/** The wallet's guess `guess` with `amount`, now. */
export const place = (w: UsdcWorld, baker: KeyPairSigner, at: PotAt, guess: bigint, amount: bigint) =>
  joinPot(w, baker, at, 0, amount, { guess });

/** Records the measure at the deadline and resolves, claiming `radius`; returns what `cake_resolve` sent. */
export async function resolveGuess(w: World, at: PotAt, price: bigint, radius: bigint, gap?: bigint) {
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  const proofs = await proofsAt(w, minuteOf(readPot(w, at.pot).deadline_at as bigint), [[FIXTURE.SOL, price]], gap);
  expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b1, proofs)]));
  return send(w, [cakeResolveIx(at.cake, at.pot, radius)]);
}

/** `pot_guess_recount` (69). */
export const recountIx = (at: PotAt): Instruction => ix([rw(at.pot), ro(at.cake), ...eventSlots()], data(69));

/** `pot_tally` (68) with NO join: a recount pass counts an entry already tallied. */
export const countAgainIx = (at: PotAt, entry: Address, baker: Address) => potTallyIx(at, entry, baker, 0, 0);

export type GuessEntry = { baker: Address; entry: Address };
export const entriesOfGuess = async (w: World, at: PotAt, bakers: Address[]): Promise<GuessEntry[]> =>
  Promise.all(bakers.map(async (baker) => ({ baker, entry: (await entryOf(w, at.pot, baker, 0)).entry })));

/** Every entry's joins read, in pages of `page` joins: the first pass counts each entry once its joins are all read. */
export async function tallyAll(w: World, at: PotAt, entries: GuessEntry[], page = 100) {
  for (const e of entries) {
    const total = Number(readPotEntry(w, e.entry).join_count);
    for (let from = 0; from < total; from += page) {
      expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, from, Math.min(page, total - from))]));
    }
  }
}

/** The passes after the first, until the radius is confirmed; returns how many were needed. */
export async function untilConfirmed(w: World, at: PotAt, entries: GuessEntry[], order = entries) {
  let passes = 0;
  while (readPot(w, at.pot).guess_state === 2) {
    expectOk(await send(w, [recountIx(at)]));
    for (const e of order) expectOk(await send(w, [await countAgainIx(at, e.entry, e.baker)]));
    passes++;
    if (passes > 30) throw new Error("endless");
  }
  return passes;
}

/** Confirms the question, tallies, runs the passes, snapshots; returns the passes after the claimed one. */
export async function toSnapshot(w: GuessWorld, at: PotAt, entries: GuessEntry[]) {
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  await tallyAll(w, at, entries);
  const passes = await untilConfirmed(w, at, entries);
  expectOk(await send(w, [await potFinalizeIx(at)]));
  return passes;
}

export const settleOf = (w: UsdcWorld, at: PotAt, baker: Address) => settleEntryIx(w, at, baker, 0);

/** The plateau curve (section 7.2) in basis points, written here from the specification. */
export function weightOf(opens: bigint, close: bigint, at: bigint): bigint {
  const e = close - opens;
  const half = e / 2n;
  const t = at - opens;
  if (t <= half) return 10_000n;
  const w = 500n + (9_500n * (e - t)) / (e - half);
  return w < 1n ? 1n : w;
}
export const weighted = (amount: bigint, w: bigint) => (amount === 0n ? 0n : (amount * w) / 10_000n || 1n);

/** The sort of rule (a): the least distance whose weighted early stake within it reaches a tenth of the weighted total. */
export function sortedRadius(rows: { guess: bigint; weighted: bigint }[], measured: bigint): bigint | null {
  const by = rows
    .map((r) => ({ d: r.guess > measured ? r.guess - measured : measured - r.guess, w: r.weighted }))
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const total = by.reduce((s, r) => s + r.w, 0n);
  if (total === 0n) return null;
  let within = 0n;
  for (const [i, r] of by.entries()) {
    within += r.w;
    if ((by[i + 1]?.d ?? -1n) !== r.d && within * 10_000n >= total * 1_000n) return r.d;
  }
  return null;
}
