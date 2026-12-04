/**
 * Purpose: one cycle's record of the counter subjects of one open Cake, a kind 19 duel's or a pot's (QUESTION-FORMATS-SPEC 1.0.6
 *          sections 3.4 and 6.3; Sprint 54's `cakes/record_counters.rs`; cake-duty.ts calls it through cake-record-tasks.ts). The
 *          baselines were read at the opening; the measure is ONE `cake_record` (`what` 1) naming EVERY subject, one account each (its
 *          pool or vault) in subject order, inside `[deadline, deadline + counter grace)`: a mask that leaves a subject out is
 *          `RecordIncomplete`, and one account that does not read fails the whole record, which writes nothing. The keeper sends it
 *          from the first second the window is open (a counter keeps moving after the deadline, and the record reads its level at
 *          that moment), one transaction, simulated first and bounded by the Cake's back-off (1 minute doubling, so three tries fit
 *          the default 300 s). The first failed try says so once (`cake_grace_ending`): when nobody records in time the Cake
 *          voids `MissedWindow`, a house failure (everything back). A Cake that mixes a counter with another source is none of this
 *          duty's (the program refuses such a Cake at its opening). A dry run is a try.
 * Version: 0.1.0
 * Sprint:  55 (lane qs)
 */
import type { Address } from "@solana/kit";

import type { CakeTask } from "./cake-duty";
import { allCounters, isCounterSource } from "./cake-counters";
import { cakeRecordIx, subjectsOf } from "./cake-ix";
import { landSteps } from "./cake-land";
import { MEASURE } from "./cake-rules";

/** The key of the duty's own back-off (pot-waiting.ts reads it, so a pot whose record is backed off is not held hot). */
export const counterKey = (cakeAt: string): string => `counterrec:${cakeAt}`;

/** Records the measure of `t`'s Cake's counters when its window is open; returns how many records landed (0 or 1). */
export async function counterTasks(t: CakeTask): Promise<number> {
  const due = t.missing.filter((m) => isCounterSource(m.source) && m.what === MEASURE && m.window === "due");
  if (due.length === 0) return 0;
  const { deps, landing, campaign, cakeAt, cake } = t;
  if (!allCounters(cake)) {
    deps.log("cake-counter-mixed", { campaign, detail: "a Cake with a counter and another source is not recorded by the keeper" });
    return 0;
  }
  const key = counterKey(cakeAt);
  if (!deps.memory.mayTry(key, t.nowMs)) return 0;
  const used = cake.subjects.slice(0, Math.min(cake.subjectCount, cake.subjects.length));
  const mask = used.reduce((bits, _, i) => bits | (1 << i), 0);
  const ix = await cakeRecordIx(cakeAt, campaign as Address, MEASURE, mask, used.map((s) => s.account as Address));
  // Lane W: the record has a window of seconds ([deadline, deadline + 300 s)), and the design's rule is that a send with a window is W.
  const landed = await landSteps(landing, "cakeRecord", `cake:${cakeAt}:counters`, [[ix]], "W");
  if (landed.ok === true) {
    deps.memory.done(key);
    return 1;
  }
  deps.memory.failed(key, t.nowMs);
  t.report.failed++;
  const detail = landed.ok === "wouldSend" ? "a dry run" : landed.detail.slice(0, 300);
  if (landed.ok === false)
    t.alert("cake_grace_ending", `${cakeAt}:counters:ending`, {
      campaign,
      subjects: subjectsOf(mask).length,
      tries: deps.memory.tries(key),
      lastAt: Number(due[0]!.lastAt!),
      error: detail,
    });
  deps.log("cake-counter-record", { campaign, tries: deps.memory.tries(key), detail });
  return 0;
}
