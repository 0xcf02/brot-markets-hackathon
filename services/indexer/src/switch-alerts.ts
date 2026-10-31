/**
 * Purpose: the switch alert (Sprint 37's "each switch flip: a runbook, an alert and a rollback", lane s37c, and its fix
 *          round): every `ConfigChanged`, whatever change it names, whose masks differ from those the config's previous
 *          event left (`ConfigInitialized` seeds them; each event carries the whole config after it, spec §6) raises one
 *          `switch_changed` line in the keeper's shape (alerts.ts), naming each feature and kind turned on and off by
 *          name, both masks before and after, and the runbook of every switch that moved (switch-diff.ts). A change that
 *          moves no bit raises nothing. A flip is the admin multisig's act (decision 7 of 2026-10-31): the alert says it
 *          happened, so a flip nobody planned is seen at once.
 * Version: 0.2.0 (the fix round: the baseline from `ConfigInitialized`, every `ConfigChanged` compared, no past flip
 *          raised again on a new or rebuilt file)
 * Sprint:  37 (V1 switch-on), lane s37c
 *
 * Which events are judged is config-watch.ts's: none the file held at start, and on a new file only recent ones.
 */
import type { Alerter } from "./alerts";
import { newEvents, NO_SWITCHES, revive, rowsOf, switchesOf } from "./config-watch";
import type { Store } from "./db/store";
import { switchDiff } from "./switch-diff";

export { featureRunbook, KINDS_RUNBOOK, SWITCH_RUNBOOKS, switchDiff } from "./switch-diff";

/** Watches the stored config events; `check` alerts on each new switch flip and returns how many it raised. */
export function switchWatch(store: Store, alerter: Alerter, o: { now?: () => number; graceMs?: number } = {}) {
  const rows = rowsOf(store, ["ConfigInitialized", "ConfigChanged"]);
  const isNew = newEvents(store, rows(), o);
  return {
    check(): number {
      let raised = 0;
      let previous = NO_SWITCHES;
      for (const row of rows()) {
        const event = revive(row);
        const judged = isNew(row);
        const after = switchesOf(event);
        if (after === null) continue;
        const before = previous;
        previous = after;
        if (!judged || event.name !== "ConfigChanged") continue;
        const diff = switchDiff(before, after);
        if (!diff.changed) continue;
        const detail = {
          ...{ features_on: diff.on.join(",") || null, features_off: diff.off.join(",") || null },
          ...{ kinds_on: diff.kindsOn.join(",") || null, kinds_off: diff.kindsOff.join(",") || null },
          ...{ features_before: before.featuresEnabled, features_after: after.featuresEnabled },
          ...{ kinds_before: before.kindsEnabled, kinds_after: after.kindsEnabled },
          ...{ runbooks: diff.runbooks.join(","), signature: row.signature, slot: row.slot },
        };
        if (alerter.alert("switch_changed", `${row.signature}:${row.ix_index}:${row.inner_index}`, detail)) raised += 1;
      }
      return raised;
    },
  };
}
