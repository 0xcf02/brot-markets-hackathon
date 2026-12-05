/**
 * Purpose: the rows of the counting page's budget (Sprint 53, the train; QUESTION-FORMATS-SPEC 1.0.6 section 13) and the world that
 *          builds each: the page that counts the LAST entry of a pass and takes the verdict, on the four ways it can end, each with
 *          Turbo on that entry, then the choices the first eight rows did not vary (second delta red team, M1 and L1; decision of
 *          2026-11-29): the entry's guess one grid point below the measured value, the pot final by a lapse instead of the team's
 *          confirm, an entry joined past the knee of the entry period, all three together, and the same on a longer question.
 *          Shared by ./questions-guess-cu.ts (the measure-cu worlds) and ./questions-guess-cu.test.ts.
 * Version: 0.1.0 (Sprint 53, the train: the rows the eight did not build)
 * Sprint:  53 (the train)
 */
import * as P from "./program";
import { entriesOfGuess, guessOpened, GRID, resolveGuess } from "./questions-guess-kit";
import { joinPot, potConfirmIx, potContestIx } from "./questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot, readPotEntry } from "./questions-pot-kit";
import { potTallyIx } from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "./setup";

export const MEASURED = 99n * E8 + E8 / 2n;
const HALF = E8 / 2n; // 0.5, the nearest distance
const FAR = 150n * E8 - MEASURED; // 50.5, the farthest distance
const DAY = 86_400n;

type Crowd = [bigint, bigint][];
/** How a pot becomes final: the team's confirm, the lapse of the review window, or a stage 1 contest nobody re-read, lapsed. */
export type Ending = "confirm" | "lapse" | "contest1";
export type Branch = {
  name: string;
  crowd: Crowd; // [guess, SOL]; crowd[0] is the entry counted last
  claim: bigint;
  /** What the pot must show once the page has run: guess_state, guess_flags & 6, the entry's flags & 12. */
  after: { state: number; flags: number; entry: number };
  turbo: boolean;
  last?: bigint; // the last entry's guess in place of crowd[0]'s (whole units)
  knee?: boolean; // the last entry joins one second past the knee of the entry period (its weight is worked out on the page)
  ending?: Ending;
  days?: bigint; // the question's deadline this many days after the opening
};

const BASE: Omit<Branch, "turbo">[] = [
  {
    name: "(a) a right claim, the entry outside it and inside the median: one verdict, one radius's sums",
    crowd: [
      [95n, 3n],
      [100n, 2n],
      [103n, 1n],
    ],
    claim: HALF,
    after: { state: 3, flags: 2, entry: 8 },
  },
  {
    name: "(b) a right claim, the entry within both radii: one verdict, both radii's sums",
    crowd: [
      [100n, 2n],
      [95n, 3n],
      [103n, 1n],
    ],
    claim: HALF,
    after: { state: 3, flags: 2, entry: 12 },
  },
  {
    name: "(c) a wrong claim and a wrong median, the entry within both: two verdicts, the bracket moved twice",
    crowd: [
      [100n, 2n],
      [95n, 3n],
      [103n, 1n],
    ],
    claim: FAR,
    after: { state: 2, flags: 2, entry: 12 },
  },
  {
    name: "(d) a wrong claim, the median confirms and its sums are copied, the entry within both",
    crowd: [
      [125n, 3n],
      [130n, 2n],
      [135n, 1n],
    ],
    claim: FAR,
    after: { state: 3, flags: 6, entry: 12 },
  },
];
const C = BASE[2]!;
const T = { ...C, turbo: true };

/** The first eight rows (Turbo off, then on), then the pages they did not build, each asserting what makes it that page. */
export const COUNTING_BRANCHES: Branch[] = [
  ...BASE.map((b) => ({ ...b, turbo: false })),
  ...BASE.map((b) => ({ ...b, name: `${b.name}, with Turbo on that entry`, turbo: true })),
  { ...T, name: "(c)+Turbo, the last entry's guess one grid point BELOW the measured value (99)", last: 99n },
  { ...T, name: "(c)+Turbo, final by the lapse of the review window", ending: "lapse" },
  { ...T, name: "(c)+Turbo, final by a stage 1 contest nobody re-read, lapsed", ending: "contest1" },
  { ...T, name: "(c)+Turbo, the entry joined one second past the knee of the entry period", knee: true },
  {
    ...T,
    name: "(c)+Turbo, all three together: guess 99, joined past the knee, a stage 1 contest lapsed",
    last: 99n,
    knee: true,
    ending: "contest1",
  },
  {
    ...T,
    name: "(c)+Turbo, all three together on a question whose deadline is 20 days after the opening",
    last: 99n,
    knee: true,
    ending: "contest1",
    days: 20n,
  },
];

/** The dearest of the rows built (the greatest measured: the three together on the longer question, 4,534 CU). */
export const DEAREST = COUNTING_BRANCHES[COUNTING_BRANCHES.length - 1]!;

/** The guess's pot on the kit's grid, with the deadline `days` days after the kit's own. */
async function opened(days?: bigint) {
  if (!days) return guessOpened(false);
  const w = await potWorld({ formats: 0b1_0000_1111 });
  const a = ask(w, {
    usdc: false,
    feeds: ["SOL"],
    format: PotFormat.Guess,
    answerCount: 0,
    values: [GRID.min, GRID.max, GRID.step],
    deadlineAt: ask(w).deadlineAt + days * DAY,
  });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  if (!at.sent.ok) throw new Error(`the long guess did not open: ${at.sent.error}`);
  return { w, at };
}

/** A world one page short of the end of a pass: every entry but `crowd[0]` tallied, and that entry's page is the instruction. */
export async function countingPage(branch: Branch) {
  const { w, at } = await opened(branch.days);
  const pot0 = readPot(w, at.pot);
  const [opens, close] = [BigInt(pot0.opens_at), BigInt(pot0.entries_close_at)];
  const bakers = [];
  for (const _ of branch.crowd) bakers.push(await fundedWallet(w, 1_000n));
  // The entry counted last joins past the knee after the others (time only moves forward): the order of joins is the only change.
  const order = branch.crowd.map((_, i) => i);
  if (branch.knee) order.push(order.shift()!);
  for (const i of order) {
    const [g, u] = branch.crowd[i]!;
    const amount = u * P.SOL;
    if (branch.knee && i === 0) setTime(w.client, opens + (close - opens) / 2n + 1n);
    const guess = (i === 0 && branch.last !== undefined ? branch.last : g) * E8;
    expectOk(
      await joinPot(w, bakers[i]!, at, 0, amount, { guess, ...(branch.turbo && i === 0 ? { turbo: amount } : {}) }),
    );
  }
  expectOk(await resolveGuess(w, at, MEASURED, branch.claim));
  const ending = branch.ending ?? "confirm";
  if (ending === "confirm") expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  else if (ending === "lapse") setTime(w.client, BigInt(readPot(w, at.pot).review_ends_at));
  else {
    expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
    const p = readPot(w, at.pot);
    setTime(w.client, BigInt(p.contest_stage_ends_at) + BigInt(p.contest_stage2_secs));
  }
  const entries = await entriesOfGuess(
    w,
    at,
    bakers.map((b) => b.address),
  );
  for (const e of entries.slice(1)) expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, 1)]));
  const last = entries[0]!;
  // What the pot shows BEFORE the page runs (the weight is worked out on the page, so the entry is read after it), held against the row's name.
  const p = readPot(w, at.pot);
  const before = { finalAt: BigInt(p.final_at), contest: Number(p.contest_state) };
  return { w, at, entry: last.entry, before, ix: await potTallyIx(at, last.entry, last.baker, 0, 1) };
}
