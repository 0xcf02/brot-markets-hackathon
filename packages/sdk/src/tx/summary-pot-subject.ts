/**
 * Purpose: one subject of a pot's opening in words, from the bytes signed (QUESTION-FORMATS-SPEC 1.0.6 sections 4.1 and 8.2), split out of
 *          ./summary-pot-words.ts (Sprint 55) to keep it under 200 lines: a price by its feed, a DBC curve or a counter's pool or vault
 *          by the read-only account it is passed (the opening passes them first after the listed ones, in subject order), with its group,
 *          field and direction. A counter says which counter it reads by source and field.
 * Version: 0.1.0
 * Sprint:  55 (lane qw); words first written in Sprint 49
 */
import { Direction, SubjectSource } from "../idl/generated/types";
import { isCounterSource } from "../read/chain/counters";
import type { Cluster } from "../read/clusters";
import { counterWords, feedName } from "./summary-cake-question";

type Subject = { source: number; field: number; group: number; direction: number; feedIndex: number };

/** Subject `i` of an opening: `i: Source of <where> (group g, field f, direction d)`. */
export function subjectWords(s: Subject, i: number, cluster: Cluster | undefined): string {
  const source = SubjectSource[s.source] ?? `source ${s.source}`;
  const passed = `passed as read-only account ${i + 1} after the listed ones`;
  const on =
    s.source === SubjectSource.PythPrice
      ? feedName(s.feedIndex, cluster)
      : s.source === SubjectSource.DbcGraduation
        ? `the Meteora DBC curve ${passed}`
        : isCounterSource(s.source)
          ? `the ${counterWords(s.source, s.field)} of the pool or vault ${passed}, counted from the opening`
          : "an account this build does not read";
  const field = s.field === 0 ? "" : `, field ${s.field}`;
  const way = s.direction === 0 ? "" : `, direction ${Direction[s.direction] ?? s.direction}`;
  return `${i}: ${source} of ${on} (group ${s.group}${field}${way})`;
}
