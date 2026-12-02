/**
 * Purpose: the second read of kind 16 (a Kamino reserve's fees), the one pool kind the SDK's `recheck` refuses: the kind is closed (its field is a
 *          balance anyone can lower, so no build opens a campaign of it; lane qp-b's interface, 2026-12-01), and `recheck` throws for it rather
 *          than re-read. This arm answers before that throw, so a campaign of the kind, should one ever be listed, is "not checked" and not final
 *          (queued once as `second_read_unchecked` in the review's last hour, for a person to read) and a void is final. No RPC call is made here.
 *          Kinds 11 to 15, 17 and 18 went to the SDK's `recheck` (`read/recheck-pools.ts`, lane `qw`) when Sprint 54's train merged the lanes:
 *          until then this arm answered for all eight and compared nothing.
 * Version: 0.3.0 (Sprint 54's train: kind 16 only, the others through the SDK's `recheck`; 0.2.0, kinds 15 to 18 too; 0.1.0, kinds 11 to 14)
 * Sprint:  54 (lane qs; narrowed at the train)
 */
import { Outcome, ReaderKind, type Campaign } from "@brot/sdk/read";

import type { Check } from "./second-check";

/** The kinds this arm answers. */
export const POOL_KINDS: readonly ReaderKind[] = [ReaderKind.KaminoReserveFeesAtLeast];

export const isPoolKind = (kind: ReaderKind): boolean => POOL_KINDS.includes(kind);

/** `listed` is RPC A's listing of the campaign (its outcome); with none, the check cannot tell a void and is tried again. */
export function checkPoolKind(listed?: Pick<Campaign, "outcome">): Check {
  if (listed?.outcome === Outcome.Void)
    return { match: null, detail: "voided: nothing was read to record a value", final: true };
  return {
    match: null,
    detail: "a closed kind (16, a Kamino reserve's fees): no second read is defined for it, a person reads it",
    final: false,
  };
}
