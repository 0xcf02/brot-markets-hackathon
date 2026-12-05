/**
 * Purpose: what the race walk draws from (Sprint 52 fix round, differential M1 and L4): each seed is one of eight kinds, so that every ending
 *          the specification has is reached by design and not by luck, and the Clock that the walk moves is monotone and small until the last
 *          third of the operations, so the windows (the baselines', the entries', the book's, the liveness's) are inside what the walk does.
 *          The kinds only bias the draws and force a few operations (a join, a touch, a bad liveness record); the program is still judged
 *          after every operation against the model of `questions-race-walk-kit.ts`, never against the plan.
 * Version: 0.1.0
 * Sprint:  52 (fix round)
 */

/** What one kind of seed does. */
export type Kind = {
  /** The kind's name. */
  name: string;
  /** Provable touches are drawn (a touch is forced early); the rest are short of their target. */
  touches: boolean;
  /** Liveness records are drawn (in the last third of the walk), with `bad` one forced first. */
  liveness: boolean;
  bad?: "stale" | "exponent";
  /** After the book closes a provable touch earlier than the book's is offered (stage 1's search finds it; stage 2 voids). */
  late: boolean;
  /** The walk's end records what is missing (true) or lets the windows lapse (false). */
  help: boolean;
};

export const KINDS: Kind[] = [
  { name: "a touch decides", touches: true, liveness: true, late: false, help: true },
  {
    name: "a touch decides, a stale liveness is never read",
    touches: true,
    liveness: true,
    bad: "stale",
    late: true,
    help: true,
  },
  {
    name: "a touch decides, an earlier one comes after the close",
    touches: true,
    liveness: true,
    late: true,
    help: true,
  },
  {
    name: "none, every feed alive, an earlier touch comes after the close",
    touches: false,
    liveness: true,
    late: true,
    help: true,
  },
  { name: "none, every feed alive", touches: false, liveness: true, late: false, help: true },
  { name: "a stale feed at the deadline", touches: false, liveness: true, bad: "stale", late: false, help: true },
  {
    name: "a feed in another exponent at the deadline",
    touches: false,
    liveness: true,
    bad: "exponent",
    late: false,
    help: true,
  },
  { name: "nobody records the liveness", touches: false, liveness: false, late: false, help: false },
];

/** The walk's phases by operation: the entry period and the first touches, the rest of the question, the deadline's neighbourhood. */
export const phaseOf = (op: number, ops: number) =>
  op < Math.floor(ops * 0.5) ? 1 : op < Math.floor(ops * 0.72) ? 2 : 3;

/**
 * The Clock at operation `op`, never before `clock`: small steps (with now and then a few hours) while the entry period runs, hours to days
 * until the deadline's neighbourhood, then the model's own edges in order: the deadline, the book's close, the liveness window's end.
 */
export function clockFor(
  op: number,
  ops: number,
  clock: bigint,
  edges: { opens: bigint; deadline: bigint; closes: bigint; grace: bigint },
  pick: (n: number) => number,
  /** The latest the Clock may go (a kind that needs its liveness records stays inside their window until they are made). */
  limit?: bigint,
): bigint {
  const phase = phaseOf(op, ops);
  if (phase === 1) return clock + BigInt(pick(40) * 60 + pick(60)) + (pick(12) === 0 ? 6n * 3_600n : 0n);
  if (phase === 2) {
    const to = clock + BigInt(1 + pick(9)) * 3_600n;
    return to < edges.deadline - 200n ? to : clock + BigInt(pick(600));
  }
  const { deadline, closes, grace } = edges;
  const at = [
    deadline - 1n,
    deadline,
    deadline + 10n,
    deadline + 120n,
    closes - 1n,
    closes,
    deadline + grace - 1n,
    deadline + grace,
    deadline + grace + 1n,
  ]
    .filter((t) => t >= clock && (limit === undefined || t <= limit))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return at.length ? at[Math.min(pick(2), at.length - 1)]! : clock;
}
