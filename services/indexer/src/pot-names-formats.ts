/**
 * Purpose: the answers of Sprint 51's four formats, named in the question's own order (QUESTION-FORMATS-SPEC 1.0.5 sections
 *          6.8 to 6.11; lane qs; the shape is api/pot-shapes.ts's `PotAnswerName` and api/pot-shapes-formats.ts), pure, from
 *          the compact values the opening names (lane qp's `shape_values.rs`): a race's answer `i` is subject `i` and the last
 *          "none by the deadline"; a period's answers are the boundaries `values[0..answers - 2]` in Unix seconds, answer 0
 *          before the first, answer `j` from boundary `j - 1` (included) to boundary `j` (excluded), the one before the last
 *          from the last boundary to the deadline, the last "not by the deadline"; a count's answers are ranges of counts, the
 *          first from 0 to the first edge `values[0]` (excluded) and the last from the last edge up (no upper bound); a
 *          ranking's six answers are the permutations of its three subjects in lexicographic order. Never sorted by money.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { Format } from "@brot/sdk/read";

import type { PotAnswerName } from "./api/pot-shapes";

const answer = (index: number, kind: PotAnswerName["kind"], over: Partial<PotAnswerName> = {}): PotAnswerName => ({
  ...{ index, kind, subject: null, low: null, high: null },
  ...over,
});

/** The six orders of three subjects, in lexicographic order of their indexes. */
export const ORDERS: readonly (readonly number[])[] = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

const text = (n: bigint) => n.toString();

/** The answers of a race, a period, a count or a ranking; `null` for any other format (the caller's rule). */
export function formatAnswers(
  format: Format,
  count: number,
  subjects: number,
  values: readonly bigint[],
  deadline: bigint,
): PotAnswerName[] | null {
  const all = (name: (i: number) => PotAnswerName) => Array.from({ length: count }, (_, i) => name(i));
  if (format === Format.Race)
    return all((i) =>
      i < subjects
        ? answer(i, "subject", { subject: i })
        : i === subjects && count === subjects + 1
          ? answer(i, "none")
          : answer(i, "unknown"),
    );
  if (format === Format.When) {
    const bounds = values.slice(0, Math.max(0, count - 2));
    return all((i) => {
      if (i === count - 1) return answer(i, "none"); // not by the deadline
      const low = i === 0 ? null : bounds[i - 1];
      const high = i === bounds.length ? deadline : bounds[i];
      return low === undefined || high === undefined
        ? answer(i, "unknown")
        : answer(i, "range", { low: low === null ? null : text(low), high: text(high) });
    });
  }
  if (format === Format.HowMany) {
    const edges = values.slice(0, Math.max(0, count - 1));
    return all((i) => {
      const low = i === 0 ? 0n : edges[i - 1];
      const high = i === count - 1 ? null : edges[i];
      return low === undefined || high === undefined
        ? answer(i, "unknown")
        : answer(i, "range", { low: text(low), high: high === null ? null : text(high) });
    });
  }
  if (format === Format.Ranking)
    return all((i) => {
      const order = count === ORDERS.length && subjects === 3 ? ORDERS[i] : undefined;
      return order === undefined ? answer(i, "unknown") : answer(i, "order", { order: [...order] });
    });
  return null;
}
