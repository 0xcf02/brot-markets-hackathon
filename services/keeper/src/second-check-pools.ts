/**
 * Purpose: the second read of kinds 11 to 18 (a pool's fee counter, a curve's graduation within a window, a vault's fees, a hub's burn counter; Sprint 54, lane qs), which the SDK's
 *          `recheck` does not name: its default arm answers "the epoch stake is read by syscall", which is false for them and, being "not checked"
 *          and not final, would read the campaign's metric account through RPC B on every pass for the whole review window for nothing. What a
 *          later read of such a pool can say: the counters the program reads only GROW (a DAMM v2 pool's `metrics.total_protocol_*` and the other
 *          cumulative counters of kinds 11, 13 and 17: collecting fees does not reset them, `readers/values/damm_v2_fees.rs`), so a later read at or
 *          above the target could in principle confirm a recorded YES, though never disprove a NO; kinds 12, 14 and 18 and a stamp written once
 *          (15) have no later read that proves what stood at the resolution. THE KEEPER DOES NOT MAKE THESE READS: the comparison belongs to the SDK's
 *          `recheck` (lane `qw`'s mirror), so for now nothing is compared. A void read nothing, so it is final; a YES or a NO is "not checked" and NOT
 *          final: the existing rule then queues it as `second_read_unchecked` once, in the review's last hour, so a person can look at it before it is
 *          paid (a house demonstration at most: they open on the house path). The queue is a line in a file, not a hold, and the second read runs
 *          only in the standby (`standby-loop.ts`): the review window ends and the campaign is finalized whether or not anyone looked. No RPC call is made here.
 *          Kind 16 is out of the program's readers (its field is a balance anyone can lower, so it does not open; lane qp-b's interface, 2026-12-01)
 *          and is named so that a return needs no second edit; kind 12 is back in them (its offset proven from the program's layout, not from a
 *          before and after capture).
 * Version: 0.2.0 (Sprint 54: kinds 15 to 18 too; 0.1.0, kinds 11 to 14)
 * Sprint:  54 (lane qs). The SDK's `recheck` for these kinds is lane `qw`'s; when it names them, replace this arm by it.
 */
import { Outcome, ReaderKind, type Campaign } from "@brot/sdk/read";

import type { Check } from "./second-check";

/** The kinds this arm answers. */
export const POOL_KINDS: readonly ReaderKind[] = [
  ReaderKind.DammV2FeesAtLeast,
  ReaderKind.AmmLockedLpAtLeast,
  ReaderKind.ClmmFeesAtLeast,
  ReaderKind.DbcGraduatedWithin,
  ReaderKind.PepperGraduated,
  ReaderKind.KaminoReserveFeesAtLeast,
  ReaderKind.KaminoVaultFeesAtLeast,
  ReaderKind.HubBurnedAtLeast,
];

export const isPoolKind = (kind: ReaderKind): boolean => POOL_KINDS.includes(kind);

/** `listed` is RPC A's listing of the campaign (its outcome); with none, the check cannot tell a void and is tried again. */
export function checkPoolKind(listed?: Pick<Campaign, "outcome">): Check {
  if (listed?.outcome === Outcome.Void)
    return { match: null, detail: "voided: nothing was read to record a value", final: true };
  return {
    match: null,
    detail:
      "a pool's, vault's or hub's counter, or a curve's graduation, cannot be read again as it was at the resolution: no second read is defined for this kind, a person reads it",
    final: false,
  };
}
