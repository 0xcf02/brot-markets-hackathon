/**
 * Purpose: the records and the books of a pot in the LiteSVM tests (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 7.1 and
 *          7.8; I25): K8's proofs of the three feeds, the baselines and measures, a pot taken to its review, what the
 *          vault holds, the books against it, and a state the program would not write. Split out of
 *          ./questions-pot-flow.ts, which re-exports it.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review; the fix round)
 */
import type { Address } from "@solana/kit";

import { decode, encode, type Layout } from "./layouts";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { CHOICE, FIXTURE, readPot, type PotAt } from "./questions-pot-kit";
import { balance, expectOk, rentFor, send, setTime, type World } from "./setup";
import { tokenBalance } from "./usdc-kit";

const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);

/** I25's itemised books: every answer's money and Turbo, the opening's prize and fee, each sponsor's two parts, the creator's. */
export function itemisedBooks(w: World, at: PotAt): bigint {
  const pot = readPot(w, at.pot);
  const sponsors = (pot.sponsors as { amount: bigint; brot_part: bigint }[]).map((s) => s.amount + s.brot_part);
  return (
    sum(pot.books.pool as bigint[]) +
    sum(pot.books.turbo as bigint[]) +
    (pot.prize_lamports as bigint) +
    (pot.opening_fee as bigint) +
    sum(sponsors) +
    (pot.creator_prize_lamports as bigint) +
    (pot.creator_prize_brot as bigint)
  );
}

/**
 * I25 after any instruction of this sprint: the vault holds exactly what `booked_in` says, and exactly what the
 * itemised books add up to, three figures that agree (a join that bumped `booked_in` and missed a pool fails here).
 */
export const booksEqualVault = (w: World, at: PotAt) => {
  const vault = held(w, at);
  return vault === (readPot(w, at.pot).snapshot.booked_in as bigint) && vault === itemisedBooks(w, at);
};

/** K8's proofs of the three feeds at `t`, in subject order. */
export const choiceProofs = (w: World, t: bigint, prices: bigint[], gap?: bigint) =>
  proofsAt(
    w,
    t,
    CHOICE.map((feed, i) => [FIXTURE[feed], prices[i]!] as [string, bigint]),
    gap,
  );

/** Records every subject's baseline (at the pot's opening minute) or measure (at its deadline). */
export async function recordAll(w: World, at: PotAt, what: 0 | 1, prices: bigint[], gap?: bigint) {
  const pot = readPot(w, at.pot);
  const t = what === 0 ? minuteOf(pot.opens_at as bigint) : (pot.deadline_at as bigint);
  const proofs = await choiceProofs(w, t, prices, gap);
  return { sent: await send(w, [cakeRecordIx(at.cake, at.pot, what, 0b111, proofs)]), proofs };
}

/**
 * From an open pot to its review: the baselines, the clock past the deadline, the measures, `cake_resolve`. Returns
 * the proofs, for stage 1's re-read.
 */
export async function resolvePot(w: World, at: PotAt, from: bigint[], to: bigint[]) {
  const baselines = await recordAll(w, at, 0, from);
  expectOk(baselines.sent);
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  const measures = await recordAll(w, at, 1, to);
  expectOk(measures.sent);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  return [...baselines.proofs, ...measures.proofs];
}

/** What the pot's vault holds beyond its rent: lamports, or units in its token vault. */
export function held(w: World, at: PotAt): bigint {
  if (readPot(w, at.pot).currency === 1) return tokenBalance(w, at.tokenVault);
  return balance(w, at.vault) - rentFor(w, 0);
}

/** Rewrites the fields named in `changes` of the account at `at` (a Pot or a PotEntry) in place, a state the program would not write. */
export function patchAccount(w: World, at: Address, layout: Layout, changes: Record<string, unknown>) {
  const account = w.client.svm.getAccount(at);
  if (!account.exists) throw new Error("no account there");
  const data = encode(layout, { ...decode(layout, account.data), ...changes });
  w.client.svm.setAccount({
    address: at,
    data,
    executable: false,
    lamports: account.lamports,
    programAddress: P.PROGRAM_ID,
    space: BigInt(data.length),
  });
}
