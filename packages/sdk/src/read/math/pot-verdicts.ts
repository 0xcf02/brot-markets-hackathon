/**
 * Purpose: the results of Sprint 51's four formats as the program's `cake_resolve` computes them, from a pot's Cake alone
 *          (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4 and 6.8 to 6.11): F8, a race (the earliest touch or stamp wins, subjects at the
 *          same moment tie, "none by the deadline" is the last answer; the result waits for the touch book's close), F9, when
 *          (the period or periods a Clock crossing's interval touches, a late read whose widened interval reaches another period
 *          voids as `MissedWindow`; an epoch's start is exact), F10, how many (the subjects whose change is past M strictly, by
 *          cross-multiplication; the count's range), and F11, a ranking (every order consistent with the changes wins, so tied
 *          subjects make several win). Mirrors programs/brot-markets/src/instructions/cakes/{pot_race,pot_when,pot_count,
 *          pot_new}.rs, each function held to its source by tests/sdk/contract-pot-new.test.ts (rust-bodies-pinned-51.ts) and the
 *          verdicts to the binary by tests/sdk/pot-verdict-parity.test.ts. A verdict is `NotYet`, a `Void` with its reason, or the
 *          `Winners` as an answer mask.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { Format, SubjectSource, VoidReason } from "../../idl/generated/types";
import { cakeMarks, hasBit, recordBit, usedSubjects } from "../cake";
import { CAKE_RESOLVE_LIMIT_SECS } from "../cake-judge";
import type { ChainTime } from "../rpc";
import {
  bit,
  CLOCK_LATE_SLOTS,
  measured,
  NOT_YET,
  voided,
  winners,
  type Judged,
  type PotJudged,
} from "./pot-verdicts-base";
import { stampCountVerdict } from "./pot-verdicts-count";
import { ledgerCakeVerdict } from "./ledger-verdict";
import { counterCakeVerdict, counterPotVerdict, readsCounters } from "./pot-verdicts-counters";

export { CLOCK_LATE_SLOTS, type PotJudged } from "./pot-verdicts-base";
export { countWinners, ORDERS, rankWinners, stampCountVerdict } from "./pot-verdicts-count";
export * from "./pot-verdicts-counters";
/** `pot_race::percent`: a race on percent targets, whose baselines fix its targets' prices. */
export const raceIsPercent = (cake: Judged): boolean => {
  const first = usedSubjects(cake)[0];
  return first !== undefined && first.source === SubjectSource.PythPrice && first.field === 1;
};

/**
 * `pot_race::earliest`: the earliest moment any subject touched or graduated, and the subjects holding it as a mask; `null` for none.
 * A subject counts only on a touch (the measure bit AND a non-zero `event_at`): a forged measure, which the program now refuses on a
 * race, is never a touch (lane qp's fix round, C1).
 */
export function raceEarliest(cake: Judged): { at: bigint; mask: number } | null {
  const count = usedSubjects(cake).length;
  const held = (i: number): bigint | null => {
    const at = cake.records[i]?.eventAt ?? 0n;
    return measured(cake, i) && at !== 0n ? at : null;
  };
  const times = Array.from({ length: count }, (_, i) => held(i)).filter((t): t is bigint => t !== null);
  if (times.length === 0) return null;
  const first = times.reduce((a, b) => (a < b ? a : b));
  let mask = 0;
  for (let i = 0; i < count; i++) if (held(i) === first) mask |= bit(i);
  return { at: first, mask };
}

/** `pot_race::decisive`: the decisive minute, the earliest event, the deadline when there is none. */
export const raceDecisive = (cake: Judged): bigint => raceEarliest(cake)?.at ?? cake.content.deadlineAt;

/** `pot_race::judge`: a race's result at `now`. */
export function raceVerdict(cake: Judged, now: bigint): PotJudged {
  if (now > cake.content.deadlineAt + BigInt(CAKE_RESOLVE_LIMIT_SECS)) return voided(VoidReason.MissedWindow);
  let waiting = false;
  if (raceIsPercent(cake)) {
    const last = cake.content.opensAt + BigInt(cake.priceGraceSecs);
    const stale = cakeMarks(cake).stale;
    for (let i = 0; i < usedSubjects(cake).length; i++) {
      const b = recordBit(i, "baseline");
      if ((stale & b) !== 0) return voided(VoidReason.StaleFeed);
      // `baseline_readable`: a recorded baseline at or below zero is no price to scale (outside cause, as F10 and F11 read a ratio).
      if (hasBit(cake.recorded, b) && (cake.records[i]?.baseline ?? 0n) <= 0n)
        return voided(VoidReason.UnreadableAccount);
      if (!hasBit(cake.recorded, b)) {
        if (now > last) return voided(VoidReason.MissedWindow);
        waiting = true;
      }
    }
  }
  if (waiting || now < cake.bookClosesAt) return NOT_YET;
  const earliest = raceEarliest(cake);
  return winners(earliest ? earliest.mask : bit(usedSubjects(cake).length));
}

/** `pot_when::answer_of`: the answer a moment `t` falls in: how many boundaries are at or before it. */
export function whenAnswerOf(cake: Judged, t: bigint): number {
  const k = Math.max(cake.answerCount - 2, 0);
  const inside = cake.content.bounds.slice(0, k).filter((b) => BigInt(b) <= t).length;
  return inside + (cake.content.deadlineAt <= t ? 1 : 0);
}

const span = (first: number, last: number): number => {
  let mask = 0;
  for (let a = first; a <= last; a++) mask |= bit(a);
  return mask;
};
const noneBit = (cake: Judged) => bit(Math.max(cake.answerCount - 1, 0));

/** `pot_when::crossed`: a recorded Clock crossing's winners: every period its interval touches; a late read across a boundary voids. */
function whenCrossed(cake: Judged, epoch: boolean): PotJudged {
  const r = cake.records[0];
  if (!r) return voided(VoidReason.UnreadableAccount);
  const [narrow, widened, read] = [r.baseline, r.eventAt, r.measure];
  if (epoch) {
    const a = whenAnswerOf(cake, read);
    return winners(span(a, a));
  }
  const late = r.measureSlot - cake.content.threshold > CLOCK_LATE_SLOTS;
  if (late && whenAnswerOf(cake, widened) !== whenAnswerOf(cake, narrow)) return voided(VoidReason.MissedWindow);
  return winners(span(whenAnswerOf(cake, narrow), whenAnswerOf(cake, read)));
}

/** `pot_when::unrecorded`: a Clock subject with no record: the target not reached by the deadline, or a record that never came. */
function whenUnrecorded(cake: Judged, time: ChainTime, epoch: boolean): PotJudged {
  const deadline = cake.content.deadlineAt;
  const now = time.unixTimestamp;
  const reached = epoch ? time.epoch >= cake.content.epochStart : time.slot >= cake.content.threshold;
  if (!reached) return now >= deadline ? winners(noneBit(cake)) : NOT_YET;
  const last = epoch ? time.epoch > cake.content.epochStart : now > deadline + BigInt(cake.counterGraceSecs);
  return last ? voided(VoidReason.MissedWindow) : NOT_YET;
}

/** `pot_when::stamped`: F9 on a DBC curve's stamp: the period of the recorded stamp, or "not by the deadline" once the grace has passed. */
function whenStamped(cake: Judged, time: ChainTime, recorded: boolean): PotJudged {
  const over = time.unixTimestamp > cake.content.deadlineAt + BigInt(cake.priceGraceSecs);
  if (recorded) {
    const a = whenAnswerOf(cake, cake.records[0]?.measure ?? 0n);
    return winners(span(a, a));
  }
  return over ? winners(noneBit(cake)) : NOT_YET;
}

/** `pot_when::judge`: F9's result at `time`. */
export function whenVerdict(cake: Judged, time: ChainTime): PotJudged {
  if (time.unixTimestamp > cake.content.deadlineAt + BigInt(CAKE_RESOLVE_LIMIT_SECS))
    return voided(VoidReason.MissedWindow);
  const recorded = measured(cake, 0);
  const subject = usedSubjects(cake)[0];
  if (subject?.source === SubjectSource.DbcGraduation) return whenStamped(cake, time, recorded);
  const epoch = subject?.field === 1;
  return recorded ? whenCrossed(cake, epoch) : whenUnrecorded(cake, time, epoch);
}

/**
 * `pot_new::judge`: the result of the Cakes this file reads (a race, F9, F10 on stamps) at `time`; `null` for any other, which
 * the SDK's earlier mirrors (F4, F5) and `countWinners` / `rankWinners` (F10 and F11 on prices, after every record is made) decide.
 */
export function newFormatVerdict(cake: Judged, time: ChainTime): PotJudged | null {
  // Sprint 54: a Cake on counters is `pot_counters.rs`'s (a pot) or `outcome.rs`'s (a duel or a line on kind 19).
  if (readsCounters(cake)) {
    const duel = cake.format === Format.Duel || cake.format === Format.OverUnder;
    return (duel ? counterCakeVerdict : counterPotVerdict)(cake, time.unixTimestamp, time.epoch);
  }
  // Sprint 55: an R3 Cake on the ledger is `ledger_outcome.rs`'s (kind 19 only).
  if (usedSubjects(cake)[0]?.source === SubjectSource.Ledger)
    return ledgerCakeVerdict(cake, time.unixTimestamp, time.epoch);
  const stamps = usedSubjects(cake)[0]?.source === SubjectSource.DbcGraduation;
  if (cake.format === Format.Race) return raceVerdict(cake, time.unixTimestamp);
  if (cake.format === Format.When) return whenVerdict(cake, time);
  if (cake.format === Format.HowMany && stamps) return stampCountVerdict(cake, time.unixTimestamp);
  return null;
}

/** `pot_new::decisive`: the decisive moment `cake_resolve` stores: a race's earliest event, every other Cake's deadline. */
export const decisiveMoment = (cake: Judged): bigint =>
  cake.format === Format.Race ? raceDecisive(cake) : cake.content.deadlineAt;
