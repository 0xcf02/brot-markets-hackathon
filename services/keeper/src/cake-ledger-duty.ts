/**
 * Purpose: one cycle's deadline Clock record of one open R3 Cake (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4 and 8.3; Ronaldo, 2026-12-04:
 *          "Keeper, já"; cake-duty.ts calls it through cake-record-tasks.ts). `cake_record` `what` 1 on a Cake with ledger subjects takes NO
 *          account and names EVERY subject in one record (`RecordIncomplete` for any other), inside `[deadline, deadline +
 *          counter_grace_secs)` (300 s by default) and once; it fixes the end of the counted range (the post's `to_slot`) and writes no
 *          measure. The window is short, so the cadence is the window's own, not the Cake duties' 1-minute doubling (fix round, red team M2):
 *          the first try at `deadline + LEDGER_SETTLE_SECS` (the price records' margin, 5 s, so a lagging node cannot refuse it as early),
 *          then a fixed `LEDGER_RETRY_MS` (10 s) until the window ends, whatever failed (a lagging simulation's `RecordOutOfWindow`, a send that
 *          did not land); due R3 Cakes go first in the Cake loop (cake-ledger.ts `ledgerFirst`) so the run's 40 s budget never starves
 *          them. One transaction, lane W, simulated first. A record someone else made first (`RecordAlreadyMade`) is done. The alert
 *          (`cake_grace_ending`, once) is on time left, not on the first failure: with 120 s or less left and no record. With no record by
 *          the window's end the Cake voids `MissedWindow`, a house failure, and the post is refused; a keeper running with KEEPER_CAKE=off
 *          never records (cake-duty.ts's backstop-only mode), so every R3 Cake voids. It acts only on a Cake that exists, so it is idle until
 *          R3 is used (nothing here switches anything). The post is the poster's, never the keeper's. A dry run is a try.
 * Version: 0.2.0 (the fix round: the window's cadence, the alert on time left; 0.1.0)
 * Sprint:  56 (lane qc)
 */
import { SubjectSource, cakeAddress } from "@brot/sdk/read";
import { buildLedgerClockRecord } from "@brot/sdk/tx";

import type { CakeTask } from "./cake-duty";
import { landSteps } from "./cake-land";
import { LEDGER_RETRY_MS, LEDGER_SETTLE_SECS } from "./cake-ledger";

/** The key of the duty's own try (memory of this machine's clock, below). */
export const ledgerClockKey = (cakeAt: string): string => `ledgerclock:${cakeAt}`;
/** Seconds of the window left at which a record still missing is alerted. */
export const ALERT_LEFT_SECS = 120n;

/** When each Cake's next try may run (this machine's ms) and how many were made: kept by the Cake memory they belong to, forgotten with it. */
const tries = new WeakMap<object, Map<string, { nextAt: number; count: number }>>();
const triesOf = (memory: object) => tries.get(memory) ?? tries.set(memory, new Map()).get(memory)!;

/** Records the deadline's Clock for `t`'s R3 Cake when its window is open; returns how many records landed (0 or 1). */
export async function ledgerClockTasks(t: CakeTask): Promise<number> {
  const now = t.view.chain.unixTimestamp;
  const due = t.missing.filter(
    (m) => m.source === SubjectSource.Ledger && m.window === "due" && now >= m.at! + LEDGER_SETTLE_SECS,
  );
  if (due.length === 0) return 0;
  const { deps, landing, campaign, cakeAt, cake } = t;
  const [mine, key] = [triesOf(deps.memory), ledgerClockKey(cakeAt)];
  const urgent = () => {
    const left = due[0]!.lastAt! + 1n - now;
    if (left <= ALERT_LEFT_SECS)
      t.alert("cake_grace_ending", `${cakeAt}:ledgerclock:ending`, {
        campaign,
        tries: mine.get(key)?.count ?? 0,
        secondsLeft: Number(left),
        lastAt: Number(due[0]!.lastAt!),
      });
  };
  if (t.nowMs < (mine.get(key)?.nextAt ?? 0)) {
    urgent();
    return 0;
  }
  if ((await cakeAddress(campaign)) !== cakeAt) {
    deps.log("cake-ledger-clock", { campaign, detail: "the Cake is not at its owner's address: not recorded" });
    return 0;
  }
  const ix = await buildLedgerClockRecord({ owner: campaign, subjectCount: cake.subjectCount });
  const landed = await landSteps(landing, "cakeRecord", `cake:${cakeAt}:ledgerclock`, [[ix]], "W");
  if (landed.ok === true || (landed.ok === false && landed.refusal === "RecordAlreadyMade")) {
    mine.delete(key);
    return landed.ok === true ? 1 : 0;
  }
  const count = (mine.get(key)?.count ?? 0) + 1;
  mine.set(key, { nextAt: t.nowMs + LEDGER_RETRY_MS, count });
  t.report.failed++;
  deps.log("cake-ledger-clock", {
    campaign,
    tries: count,
    detail: landed.ok === "wouldSend" ? "a dry run" : landed.detail.slice(0, 300),
  });
  urgent();
  return 0;
}
