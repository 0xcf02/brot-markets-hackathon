/**
 * Purpose: the second read of kinds 11, 13 and 14 (a pool's fee counter, a curve's graduation within a window; Sprint 54, lane qs), which the SDK's
 *          `recheck` does not name: its default arm answers "the epoch stake is read by syscall", which is false for them and, being "not checked"
 *          and not final, would read the campaign's metric account through RPC B on every pass for the whole review window for nothing. What a
 *          later read of such a pool can say about the recorded value: a protocol-fee counter of a DAMM v2 pool is claimed by its owner and falls
 *          back (it can be below the recorded value on a YES that was true), the CLMM's total only grows but may pass a target a NO was recorded
 *          against after the deadline, and a curve's graduation stamp is read against a launch time the campaign does not keep: so no later read
 *          proves or disproves the recorded outcome, and nothing is compared. A void read nothing, so it is final; a YES or a NO is "not checked"
 *          and NOT final: the existing rule then queues it as `second_read_unchecked` once, in the review's last hour, so a person looks at every
 *          resolution of these kinds before it can be paid (a house demonstration at most: they open on the house path). No RPC call is made here.
 *          Kind 12 is out of the program's readers until its capture; its number is named too so that its return needs no second edit.
 * Version: 0.1.0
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
];

export const isPoolKind = (kind: ReaderKind): boolean => POOL_KINDS.includes(kind);

/** `listed` is RPC A's listing of the campaign (its outcome); with none, the check cannot tell a void and is tried again. */
export function checkPoolKind(listed?: Pick<Campaign, "outcome">): Check {
  if (listed?.outcome === Outcome.Void)
    return { match: null, detail: "voided: nothing was read to record a value", final: true };
  return {
    match: null,
    detail:
      "a pool's counter or a curve's graduation cannot be read again as it was at the resolution: no second read is defined for this kind, a person reads it",
    final: false,
  };
}
