/**
 * Purpose: one cycle's deadline Clock record of one open R3 Cake (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4 and 8.3; Ronaldo, 2026-12-04:
 *          "Keeper, já"; cake-duty.ts calls it through cake-record-tasks.ts). `cake_record` `what` 1 on a Cake with ledger subjects takes NO
 *          account and names EVERY subject in one record (`RecordIncomplete` for any other), inside `[deadline, deadline +
 *          counter_grace_secs)` (300 s by default) and once; it fixes the end of the counted range (the post's `to_slot`) and writes no
 *          measure. The keeper sends it from the deadline's own second, lane W (a window of seconds), one transaction, simulated first and
 *          bounded by the Cake's own back-off (1 minute doubling: three tries fit 300 s). A record someone else made first
 *          (`RecordAlreadyMade`) is done. The first failed try says so once (`cake_grace_ending`): with no record by the window's end the Cake
 *          voids `MissedWindow`, a house failure, and the post is refused. It acts only on a Cake that exists, so it is idle until R3 is used
 *          (nothing here switches anything). The post is the poster's, never the keeper's. A dry run is a try.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { SubjectSource, cakeAddress } from "@brot/sdk/read";
import { buildLedgerClockRecord } from "@brot/sdk/tx";

import type { CakeTask } from "./cake-duty";
import { landSteps } from "./cake-land";

/** The key of the duty's own back-off. */
export const ledgerClockKey = (cakeAt: string): string => `ledgerclock:${cakeAt}`;

/** Records the deadline's Clock for `t`'s R3 Cake when its window is open; returns how many records landed (0 or 1). */
export async function ledgerClockTasks(t: CakeTask): Promise<number> {
  const due = t.missing.filter((m) => m.source === SubjectSource.Ledger && m.window === "due");
  if (due.length === 0) return 0;
  const { deps, landing, campaign, cakeAt, cake } = t;
  const key = ledgerClockKey(cakeAt);
  if (!deps.memory.mayTry(key, t.nowMs)) return 0;
  if ((await cakeAddress(campaign)) !== cakeAt) {
    deps.log("cake-ledger-clock", { campaign, detail: "the Cake is not at its owner's address: not recorded" });
    return 0;
  }
  const ix = await buildLedgerClockRecord({ owner: campaign, subjectCount: cake.subjectCount });
  const landed = await landSteps(landing, "cakeRecord", `cake:${cakeAt}:ledgerclock`, [[ix]], "W");
  if (landed.ok === true || (landed.ok === false && landed.refusal === "RecordAlreadyMade")) {
    deps.memory.done(key);
    return landed.ok === true ? 1 : 0;
  }
  deps.memory.failed(key, t.nowMs);
  t.report.failed++;
  const detail = landed.ok === "wouldSend" ? "a dry run" : landed.detail.slice(0, 300);
  if (landed.ok === false)
    t.alert("cake_grace_ending", `${cakeAt}:ledgerclock:ending`, {
      campaign,
      tries: deps.memory.tries(key),
      lastAt: Number(due[0]!.lastAt!),
      error: detail,
    });
  deps.log("cake-ledger-clock", { campaign, tries: deps.memory.tries(key), detail });
  return 0;
}
