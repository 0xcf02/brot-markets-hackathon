/**
 * Purpose: the worlds of the shared (non-guess) `pot_tally` page's budget under the conditions the baseline row left out (Sprint 54,
 *          carried from the second delta red team): the page's one entry joined past the knee of the entry period (its weight is worked
 *          out on the page), the pot final by the lapse of the review window instead of the team's confirm, Turbo on the entry, and
 *          two joins on one page; and the two pages of the typed guess that had no line of their own: an entry with two joins, and a
 *          recount page under a lapse. Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  54 (the pots' carried items)
 */
import type { Instruction } from "@solana/kit";

import { cakeResolveIx } from "./questions-cake-flow";
import { COUNTING_BRANCHES, type Branch } from "./questions-guess-cu-rows";
import { countAgainIx, entriesOfGuess, guessOpened, recountIx, resolveGuess, tallyAll } from "./questions-guess-kit";
import { joinPot, potConfirmIx, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import { entriesOf, potTallyIx } from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime, type World } from "./setup";
import * as P from "./program";

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [(FROM[0]! * 98n) / 100n, (FROM[1]! * 110n) / 100n, (FROM[2]! * 98n) / 100n];

/** What makes a page that page: the join(s) of its one entry, how the pot became final. */
export type PlainRow = { name: string; turbo?: boolean; knee?: boolean; lapse?: boolean; joins?: number };

export const PLAIN_ROWS: PlainRow[] = [
  { name: "one join on the plateau, the team's confirm (the baseline row)" },
  { name: "one join, Turbo on it", turbo: true },
  { name: "one join, final by the lapse of the review window", lapse: true },
  { name: "one join one second past the knee of the entry period", knee: true },
  { name: "one join, Turbo, past the knee, final by the lapse", turbo: true, knee: true, lapse: true },
  { name: "two joins on one page, plateau, the team's confirm", joins: 2 },
  {
    name: "two joins, the second past the knee, Turbo, final by the lapse",
    joins: 2,
    turbo: true,
    knee: true,
    lapse: true,
  },
];

/** The page that tallies the entry of a plain F4 pot (answer 1 rises most): `row`'s joins, finality and weights. */
export async function plainPage(
  row: PlainRow,
): Promise<{ w: World; ix: Instruction; entry: Awaited<ReturnType<typeof entriesOf>>[number] }> {
  const w = await potWorld();
  const at = await openPot(w, ask(w));
  expectOk(at.sent);
  expectOk((await recordAll(w, at, 0, FROM)).sent);
  const pot = readPot(w, at.pot);
  const [opens, close] = [BigInt(pot.opens_at), BigInt(pot.entries_close_at)];
  const unit = 10n ** 9n;
  const [early, baker] = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
  expectOk(await joinPot(w, early, at, 0, unit));
  const joins = row.joins ?? 1;
  for (let i = 0; i < joins; i++) {
    // The last join of the entry is the one past the knee: time only moves forward.
    if (row.knee && i === joins - 1) setTime(w.client, opens + (close - opens) / 2n + 1n);
    expectOk(await joinPot(w, baker, at, 1, unit, row.turbo ? { turbo: unit } : {}));
  }
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  expectOk((await recordAll(w, at, 1, TO)).sent);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  if (row.lapse) setTime(w.client, BigInt(readPot(w, at.pot).review_ends_at));
  else expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  const [entry] = await entriesOf(w, at, [baker.address]);
  return { w, ix: await potTallyIx(at, entry!.entry, entry!.baker, 0, joins), entry: entry! };
}

/** The guess's page of one entry with TWO joins (the last entry of a pass, the verdict taken), branch (c) with Turbo, past the knee. */
export async function guessTwoJoins(): Promise<{ w: World; ix: Instruction }> {
  const b: Branch = COUNTING_BRANCHES.find((x) => x.name.includes("all three together on a question"))!;
  const { w, at } = await guessOpened(false);
  const [opens, close] = [BigInt(readPot(w, at.pot).opens_at), BigInt(readPot(w, at.pot).entries_close_at)];
  const bakers = [];
  for (const _ of b.crowd) bakers.push(await fundedWallet(w, 1_000n));
  for (const i of [1, 2, 0]) {
    const [g, u] = b.crowd[i]!;
    if (i === 0) setTime(w.client, opens + (close - opens) / 2n + 1n);
    const guess = (i === 0 ? 99n : g) * E8;
    const amount = u * P.SOL;
    expectOk(await joinPot(w, bakers[i]!, at, 0, amount, { guess, ...(i === 0 ? { turbo: amount } : {}) }));
    if (i === 0) expectOk(await joinPot(w, bakers[i]!, at, 0, amount, { guess, turbo: amount }));
  }
  expectOk(await resolveGuess(w, at, 50n * E8 + E8 / 2n, b.claim));
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  const entries = await entriesOfGuess(
    w,
    at,
    bakers.map((x) => x.address),
  );
  for (const e of entries.slice(1)) expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, 1)]));
  const last = entries[0]!;
  return { w, ix: await potTallyIx(at, last.entry, last.baker, 0, 2) };
}

/** A RECOUNT page under a lapse: the first pass failed (a wrong claim, the median too), the pot is final by the lapse, the recount runs and its pages count again; the instruction is the last. */
export async function recountPage(): Promise<{ w: World; ix: Instruction }> {
  const b: Branch = COUNTING_BRANCHES.find((x) => x.name.startsWith("(c) a wrong claim") && !x.turbo)!;
  const { w, at } = await guessOpened(false);
  const bakers = [];
  for (const [g, u] of b.crowd) {
    const baker = await fundedWallet(w, 1_000n);
    expectOk(await joinPot(w, baker, at, 0, u * P.SOL, { guess: g * E8 }));
    bakers.push(baker);
  }
  expectOk(await resolveGuess(w, at, 99n * E8 + E8 / 2n, b.claim));
  setTime(w.client, BigInt(readPot(w, at.pot).review_ends_at));
  const entries = await entriesOfGuess(
    w,
    at,
    bakers.map((x) => x.address),
  );
  await tallyAll(w, at, entries);
  if (readPot(w, at.pot).guess_state !== 2) throw new Error("the first pass was meant to fail");
  expectOk(await send(w, [recountIx(at)]));
  for (const e of entries.slice(1)) expectOk(await send(w, [await countAgainIx(at, e.entry, e.baker)]));
  const last = entries[0]!;
  return { w, ix: await countAgainIx(at, last.entry, last.baker) };
}
