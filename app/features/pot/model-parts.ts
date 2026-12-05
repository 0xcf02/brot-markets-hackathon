/**
 * Purpose: the parts of a pot's page model that are decisions about words (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1, 6.4,
 *          7.4 and 14; Sprint 50's fix round): a pot's money as a person reads it, the state key from the SDK's state, the
 *          snapshot's mode and the payments' progress ("Paid" only when payments are done and someone was paid), the
 *          effective entry close (the clock's, or a Clock question's lock when that comes first), the measured period of a
 *          "rises most" question, each subject's change once both records exist and the winners (the Cake's in review, the
 *          pot's once the snapshot is taken). Pure, so a test reads it without a page.
 * Version: 0.2.0 (Sprint 53: a guess's one-sided state line; 0.1.0)
 * Sprint:  50 (lane qw, the fix round); 53
 */
import {
  CakeState,
  clockLockReached,
  Format,
  formatBps,
  formatScaled,
  formatSol,
  formatUtc,
  PotSettleMode,
  projectedStart,
  Status,
  SubjectSource,
  usedSubjects,
  VoidReason,
  type Cake,
  type ChainTime,
  type EpochPace,
  type Pot,
  type PotPublicView,
} from "@brot/sdk/read";

import { POT_COPY } from "./copy";
import { GUESS } from "./guess-copy";

/** A pot's money as a person reads it: SOL to nine places trimmed, USDC to six. */
export function moneyText(units: bigint, usdc: boolean): string {
  const text = usdc ? formatScaled(units, -6) : formatSol(units);
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

export type StateKey = keyof typeof POT_COPY.state;

/**
 * The page's state word: the SDK's state, but "Paid" only once the payments are done (`Settled`) and the pot was a split; a
 * pot still paying says so, and one nobody won as a split (one answer only, nobody right) is "Settled".
 */
export function stateKeyOf(v: Pick<PotPublicView, "state" | "settled" | "settleMode">): StateKey {
  if (v.state !== "Paid") return v.state;
  if (!v.settled) return "Paying";
  return v.settleMode === PotSettleMode.Split ? "Paid" : "Settled";
}

/** Whether every early guess lay within the confirmed radius: the guess pass's stake within is the whole early pool (no money outside). */
export const guessAllWithin = (pot: Partial<Pick<Pot, "books" | "guess">>): boolean =>
  pot.books !== undefined &&
  pot.guess !== undefined &&
  pot.guess.stakeWithin === (pot.books.pool[0] ?? 0n) - (pot.books.late[0] ?? 0n);

/** The state's line: a void by its reason, a one-sided or nobody-right pot by what it paid back. */
export function stateLineOf(
  v: PotPublicView,
  pot: Pick<Pot, "oneSidedFeeBps"> & Partial<Pick<Pot, "books" | "guess">>,
  guess = false,
): string {
  if (v.state === "Void") return POT_COPY.voided(v.voidReason);
  // A contested result is not final: it says so (a race decided early may still be voided by the contest).
  if (v.state === "InReview" && v.contested) return POT_COPY.contested;
  // A race decided early, its review running and nobody having contested it (the SDK's `earlyLineShown`, Sprint 51).
  if (v.decidedEarly) return POT_COPY.decidedEarly;
  const key = stateKeyOf(v);
  // A guess has no answers: its one-sided pot says it in its own words, never "one answer", and says "among the closest" only when nothing
  // lay outside the radius (Sprint 53, red team M1, fix round D19); never before the payments are done.
  if (guess && v.settleMode === PotSettleMode.OneSided && key === "Settled")
    return guessAllWithin(pot) ? GUESS.oneSided : GUESS.nobodyPaid;
  if (key === "Settled" && v.settleMode === PotSettleMode.OneSided)
    return POT_COPY.oneSided(formatBps(pot.oneSidedFeeBps).replace(".00%", "%"));
  if (key === "Settled" && v.settleMode === PotSettleMode.NobodyRight) return POT_COPY.nobodyRight;
  return POT_COPY.stateLine[key];
}

const isClock = (cake: Cake) => usedSubjects(cake).some((s) => s.source === SubjectSource.Clock);

/**
 * A Clock question's joins lock by the SDK's one rule (`clockLockReached`, section 3.4): F5's when the epoch it measures is over
 * (`epoch >= epoch_end`), F9's when the Clock reaches its own target (the slot or the epoch N); any other question never.
 */
export const clockLocked = (cake: Cake, chain: ChainTime): boolean => clockLockReached(cake, chain);

/**
 * The effective entry close (section 3.4: "the earlier of the two"): the pot's own time, and for a Clock question the lock,
 * the projected start of the epoch it measures at the measured pace, when that comes first. Without the pace, the pot's time
 * with the lock named ("or when the question locks, if that comes first"); once locked, one line says so.
 */
export function closeOf(cake: Cake, entriesCloseAt: bigint, chain?: ChainTime, pace?: EpochPace | null): string {
  if (!isClock(cake)) return `${POT_COPY.closeLabel}: ${formatUtc(entriesCloseAt)}`;
  if (chain && clockLocked(cake, chain)) return POT_COPY.locked;
  // F5 projects the end of the epoch it measures, F9 the start of its epoch N; F9 on a slot has no projection (no slot has a date).
  const first = usedSubjects(cake)[0];
  const target =
    cake.format === Format.When ? (first?.field === 1 ? cake.content.epochStart : null) : cake.content.epochEnd;
  let lock: bigint | null = null;
  try {
    lock = chain && pace && target !== null ? projectedStart(target, chain, pace) : null;
  } catch {
    lock = null;
  }
  if (lock === null) return `${POT_COPY.closeLabel}: ${formatUtc(entriesCloseAt)}, ${POT_COPY.closeLock}`;
  return `${POT_COPY.closeLabel}: ${formatUtc(lock < entriesCloseAt ? lock : entriesCloseAt)}`;
}

/**
 * "From the opening (date, time) to <date>": what a question measured from its baseline measures: "rises most" and "falls most",
 * how many and the ranking on prices, and a race on percent targets (Sprint 51); a level question (ranges, an absolute race, when)
 * measures no period.
 */
export const measuredOf = (cake: Cake, opensAt: bigint, deadlineAt: bigint): string | null => {
  const first = usedSubjects(cake)[0];
  const fromBaseline =
    cake.format === Format.MultipleChoice ||
    ((cake.format === Format.HowMany || cake.format === Format.Ranking) && first?.source === SubjectSource.PythPrice) ||
    (cake.format === Format.Race && first?.source === SubjectSource.PythPrice && first.field === 1);
  return fromBaseline ? POT_COPY.measured(formatUtc(opensAt), formatUtc(deadlineAt).slice(0, 10)) : null;
};

/** A change in basis points as a signed percentage: `+1.23%`, `-0.50%`. */
const signed = (bps: bigint) => `${bps > 0n ? "+" : ""}${formatBps(bps)}`;

/**
 * Each subject's change once the Cake resolved and both its records exist (section 6.4: "falls most" is the lowest change and
 * the page shows each one); `null` for a subject without both, and for every subject before the Cake resolves.
 */
export function changesOf(cake: Cake): (string | null)[] {
  if (cake.format !== Format.MultipleChoice || cake.state !== CakeState.Resolved) return [];
  return usedSubjects(cake).map((_, i) => {
    const r = cake.records[i];
    return r && r.baselineSlot !== 0n && r.measureSlot !== 0n && r.baseline > 0n
      ? signed(((r.measure - r.baseline) * 10_000n) / r.baseline)
      : null;
  });
}

/** The answers that won, as the mask the page marks: the pot's once the snapshot is taken, the Cake's while it is read. */
export function winnersOf(pot: Pot, cake: Cake, v: PotPublicView): { mask: number; final: boolean } {
  if (pot.status === Status.Settling || pot.status === Status.Settled)
    return { mask: v.voidReason === VoidReason.None ? pot.winners : 0, final: true };
  const read = cake.state === CakeState.Resolved && v.voidReason === VoidReason.None;
  return { mask: read ? cake.winners : 0, final: v.state === "Final" };
}
