/**
 * Purpose: one cycle's Clock records of one open pot Cake (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.5; cake-duty.ts
 *          calls it): a Clock subject's baseline is the start of epoch E, recorded in E, and its measure epoch E's average
 *          slot time in milliseconds, recorded in E + 1, each with the Clock sysvar as the record's proof account and only
 *          inside its epoch (the program refuses a record outside it, `RecordOutOfWindow`). A record is one transaction,
 *          bounded and retried like the other duties (cake-memory.ts); a failure logs and backs off, and a Cake whose
 *          window lapsed is resolved by cake-duty.ts as a missed window, never recorded late.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot's F5)
 */
import { CLOCK_SYSVAR_ID } from "@brot/sdk/read";

import type { CakeTask } from "./cake-duty";
import { cakeRecordIx } from "./cake-ix";
import { isClockSource } from "./cake-rules";
import { landSteps } from "./cake-land";

/** Records every Clock record of `t`'s Cake that is due in this epoch; returns how many landed. */
export async function clockTasks(t: CakeTask): Promise<number> {
  const { deps, landing, campaign, cakeAt, report } = t;
  let recorded = 0;
  for (const m of t.missing.filter((x) => isClockSource(x.source) && x.window === "due")) {
    const key = `clockrec:${cakeAt}:${m.subject}:${m.what}`;
    if (!deps.memory.mayTry(key, t.nowMs)) continue;
    const ix = await cakeRecordIx(cakeAt, campaign, m.what, 2 ** m.subject, [CLOCK_SYSVAR_ID]);
    const landed = await landSteps(landing, "cakeRecord", `cake:${cakeAt}:clock:${m.subject}:${m.what}`, [[ix]]);
    if (landed.ok === true) {
      recorded++;
      deps.memory.done(key);
      continue;
    }
    deps.memory.failed(key, t.nowMs);
    report.failed++;
    const detail = landed.ok === "wouldSend" ? "a dry run" : landed.detail;
    deps.log("cake-clock-record", {
      campaign,
      subject: m.subject,
      what: m.what,
      tries: deps.memory.tries(key),
      detail,
    });
  }
  return recorded;
}
