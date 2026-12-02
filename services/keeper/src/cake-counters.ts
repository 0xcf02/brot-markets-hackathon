/**
 * Purpose: a Cake's counter subjects as the keeper reads them (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4 and 6.3, Sprint 54's
 *          `cakes/record_counters.rs`): the sources that are counters (6 a DAMM v2 pool's fees, 8 a CLMM pool's, 11 a Kamino
 *          vault's), whose baseline the program reads at the opening and whose measure is ONE `cake_record` of every subject together,
 *          one account each in subject order, inside `[deadline_at, deadline_at + counter_grace_secs)` (300 s by default). The
 *          window is a half-open one: the measure lapses at `deadline + grace` itself (`outcome.rs` `lapsed`, the SDK's `cakeLapsed`).
 * Version: 0.1.0
 * Sprint:  55 (lane qs: the keeper's record of counter subjects)
 */
import { SubjectSource, type Cake } from "@brot/sdk/read";

/** Sources 6, 8 and 11 (`counters::is_counter`). Source 7 stays closed on a Cake, and 9, 10 and 12 serve no Cake question. */
export const isCounterSource = (source: number): boolean =>
  source === SubjectSource.DammV2Fees || source === SubjectSource.ClmmFees || source === SubjectSource.KaminoVaultFees;

/** The window of a counter's measure: due from the deadline to the last second before `deadline + grace`, lapsed from it. */
export function measureWindow(cake: Pick<Cake, "content" | "counterGraceSecs">, now: bigint) {
  const at = cake.content.deadlineAt;
  const lastAt = at + BigInt(cake.counterGraceSecs) - 1n;
  return { at, lastAt, window: now < at ? ("later" as const) : now > lastAt ? ("lapsed" as const) : ("due" as const) };
}

/** Whether every subject in use is a counter: the only Cakes whose one record `cake_record` takes whole (a mix is none of the keeper's). */
export const allCounters = (cake: Pick<Cake, "subjects" | "subjectCount">): boolean => {
  const used = cake.subjects.slice(0, Math.min(cake.subjectCount, cake.subjects.length));
  return used.length > 0 && used.every((s) => isCounterSource(s.source));
};
