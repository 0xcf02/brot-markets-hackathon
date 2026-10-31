/**
 * Purpose: the voucher alert (Sprint 37 lane s37c's fix round [FD 2026-10-31, Ronaldo; to review with the partners],
 *          red team 5): a `VoucherReclaimed` while the VOUCHER switch is off (the config the last `ConfigInitialized` or
 *          `ConfigChanged` before it left, in chain order) raises one `voucher_reclaimed_off` line: the voucher went back
 *          to its loader at its expiry while its baker could not spend it, and the Crumbs the baker exchanged for it are
 *          not refunded by any code (an open question for the partners). The line names the voucher, its amount
 *          (lamports, or units for a USDC voucher), the transaction and the runbook (deploy/vps/runbooks/voucher-reclaimed-off.md), never the baker's wallet. A
 *          reclaim with VOUCHER on (an unspent voucher at its expiry) raises nothing. Which events are judged is
 *          config-watch.ts's: none the file held at start, and on a new file only recent ones.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { FEATURES } from "@brot/sdk/read";

import type { Alerter } from "./alerts";
import { newEvents, NO_SWITCHES, revive, rowsOf, switchesOf } from "./config-watch";
import type { Store } from "./db/store";

export const VOUCHER_RUNBOOK = "deploy/vps/runbooks/voucher-reclaimed-off.md";

/** Watches the reclaims against the switches; `check` alerts on each new reclaim made while VOUCHER was off. */
export function voucherWatch(store: Store, alerter: Alerter, o: { now?: () => number; graceMs?: number } = {}) {
  const rows = rowsOf(store, ["ConfigInitialized", "ConfigChanged", "VoucherReclaimed"]);
  const isNew = newEvents(store, rows(), o);
  return {
    check(): number {
      let raised = 0;
      let switches = NO_SWITCHES;
      for (const row of rows()) {
        const event = revive(row);
        const judged = isNew(row);
        switches = switchesOf(event) ?? switches;
        if (!judged || event.name !== "VoucherReclaimed") continue;
        if ((switches.featuresEnabled & FEATURES.voucher) !== 0) continue;
        const detail = {
          ...{ voucher: String(event.data.voucher), amount: event.data.lamports.toString() },
          ...{ runbook: VOUCHER_RUNBOOK, signature: row.signature, slot: row.slot },
        };
        if (alerter.alert("voucher_reclaimed_off", `${row.signature}:${row.ix_index}:${row.inner_index}`, detail))
          raised += 1;
      }
      return raised;
    },
  };
}
