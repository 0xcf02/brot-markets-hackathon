/**
 * Purpose: what names a pot's question without a second request (QUESTION-FORMATS-SPEC 1.0.5 sections 6.4, 6.5 and 9;
 *          Sprint 50, lane qs; the shape is api/pot-shapes.ts's `PotNames`), pure, from the verified opening
 *          (pot-content.ts): the format, the deadline, each subject (its source, field, key and duel group), the order, F5's
 *          unit and epochs, and every answer in the question's own order. F4 (`MultipleChoice`): answer `i` is subject `i`
 *          (the Cake keeps an unordered set in ascending account order), and the last answer is "none" when the pot has
 *          one more answer than subjects ("graduates first"). F5 (`Ranges`): `answer_count - 1` bounds, strictly
 *          increasing, make the ranges, the lowest below the first bound and the highest from the last, each range's low
 *          bound inclusive and its high bound exclusive [PROP: the program's F5 verdict, `cakes/pot_outcome.rs`, is lane
 *          qp's and is read again when it lands]. A format a later sprint builds names its answers `unknown`, so the page
 *          still lists every one (since Sprint 51 a race, a period, a count and a ranking are named: pot-names-formats.ts). The unit of F5's measure follows its subject: a price ("price", with its exponent once
 *          a record carries it), the Clock's average slot time ("ms"), a stake pool's size ("lamports"), else "count".
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot)
 */
import { Format, SubjectSource, type PotAsk, type StoredSubject } from "@brot/sdk/read";

import type { PotAnswerName, PotNames } from "./api/pot-shapes";
import type { PotOpenedEvent } from "./pot-events";
import { formatAnswers } from "./pot-names-formats";

const hex = (bytes: ArrayLike<number>) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const POOLS: readonly number[] = [SubjectSource.StakePoolYield, SubjectSource.StakePoolSize];

const answer = (index: number, kind: PotAnswerName["kind"], over: Partial<PotAnswerName> = {}): PotAnswerName => ({
  ...{ index, kind, subject: null, low: null, high: null },
  ...over,
});

/** Every answer of the question, `count` of them, named by the format's rule; `unknown` where it names none. */
export function answersOf(
  format: Format,
  count: number,
  subjects: number,
  values: readonly bigint[],
  deadline = 0n,
): PotAnswerName[] {
  const sprint51 = formatAnswers(format, count, subjects, values, deadline); // a race, a period, a count, a ranking
  if (sprint51 !== null) return sprint51;
  return Array.from({ length: count }, (_, i): PotAnswerName => {
    if (format === Format.MultipleChoice) {
      if (i < subjects) return answer(i, "subject", { subject: i });
      return i === subjects && count === subjects + 1 ? answer(i, "none") : answer(i, "unknown");
    }
    if (format === Format.Ranges) {
      const bounds = values.slice(0, count - 1);
      const low = i === 0 ? null : bounds[i - 1];
      const high = i === count - 1 ? null : bounds[i];
      return low === undefined || high === undefined
        ? answer(i, "unknown")
        : answer(i, "range", {
            ...{ low: low === null ? null : low.toString(), high: high === null ? null : high.toString() },
          });
    }
    return answer(i, "unknown");
  });
}

const unitOf = (format: Format, source: SubjectSource | undefined): PotNames["unit"] => {
  if (format !== Format.Ranges || source === undefined) return null;
  if (source === SubjectSource.PythPrice) return "price";
  if (source === SubjectSource.Clock) return "ms";
  return source === SubjectSource.StakePoolSize ? "lamports" : "count";
};

/** The names of a verified opening; `exponent` is the first price record's, when there is one. */
export function namesOf(
  opened: PotOpenedEvent,
  ask: PotAsk,
  stored: readonly StoredSubject[],
  exponent: number | null,
): PotNames {
  const c = opened.data;
  const source = stored[0]?.source;
  const subjects = stored.map((s, i) => ({
    source: SubjectSource[s.source] ?? "unknown",
    field: ask.subjects[i]?.field ?? 0,
    key: s.source === SubjectSource.PythPrice ? hex(s.feedId) : s.account,
    group: s.group,
  }));
  return {
    format: Format[c.format] ?? "unknown",
    answer_count: c.answerCount,
    deadline_at: c.deadlineAt.toString(),
    subjects,
    order_desc: ask.orderDesc ?? false,
    unit: unitOf(c.format, source),
    exponent: source === SubjectSource.PythPrice ? exponent : null,
    epochs:
      source !== undefined && POOLS.includes(source)
        ? { start: (ask.epochStart ?? 0n).toString(), end: (ask.epochEnd ?? 0n).toString() }
        : null,
    answers: answersOf(c.format, c.answerCount, c.subjectCount, ask.values ?? [], c.deadlineAt),
  };
}
