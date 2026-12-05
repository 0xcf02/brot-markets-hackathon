/**
 * Purpose: one cycle's stamps of one open pot Cake (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 5.1, question 68; lane
 *          qp's `cake_record` `what` 2; cake-duty.ts calls it): a DBC curve's stamp is its own `finish_curve_timestamp`,
 *          recorded as the subject's measure at or before the deadline and posted inside the price grace after it, the
 *          curve's `VirtualPool` the record's one account. From the deadline the keeper tries each curve's stamp, one
 *          transaction each, bounded and retried like the other duties (cake-memory.ts); a curve that has not graduated has no
 *          stamp and the program refuses the record, which is that try's failed back-off and no alert: once every curve is
 *          stamped, or the grace is over, `cake_resolve` decides (the earliest stamp wins, "none" wins with no stamp).
 *          Bounded by the budget of cake-duty.ts. A dry run is a try, as the Clock's.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import type { Address } from "@solana/kit";
import { Format } from "@brot/sdk/read";

import type { CakeTask } from "./cake-duty";
import { cakeStampIx } from "./cake-ix";
import { landSteps } from "./cake-land";
import { isStampSource } from "./cake-rules";
import { raceStamps } from "./race-stamps";

/** Records every curve's stamp of `t`'s Cake that is due; returns how many landed. */
export async function stampTasks(t: CakeTask): Promise<number> {
  const { deps, landing, campaign, cakeAt } = t;
  // A race (question 87) is stamped as each curve graduates, not from the deadline (race-stamps.ts; diff audit H2).
  if (t.cake.format === Format.Race) return raceStamps(t);
  let recorded = 0;
  for (const m of t.missing.filter((x) => isStampSource(x.source) && x.window === "due")) {
    const key = `stamprec:${cakeAt}:${m.subject}`;
    if (!deps.memory.mayTry(key, t.nowMs)) continue;
    const curve = t.cake.subjects[m.subject]!.account as Address;
    const ix = await cakeStampIx(cakeAt, campaign, 2 ** m.subject, [curve]);
    const landed = await landSteps(landing, "cakeRecord", `cake:${cakeAt}:stamp:${m.subject}`, [[ix]]);
    if (landed.ok === true) {
      recorded++;
      deps.memory.done(key);
      continue;
    }
    deps.memory.failed(key, t.nowMs);
    const detail = landed.ok === "wouldSend" ? "a dry run" : landed.detail;
    // A curve that has not graduated is refused by the program: expected, so no failed report, only the journal.
    deps.log("cake-stamp-record", { campaign, subject: m.subject, tries: deps.memory.tries(key), detail });
  }
  return recorded;
}
