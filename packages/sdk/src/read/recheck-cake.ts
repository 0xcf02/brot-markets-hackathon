/**
 * Purpose: `recheck`'s kind 19 arm (BR-23): the Cake its campaign read, re-read through the caller's RPC. Kind 19
 *          records the Cake's winning answers (bit 0 the first, bit 1 the second), never a measured value.
 * Version: 0.1.0
 * Sprint:  47 (lane qw; the fix round, red team M6)
 *
 * `consistent` is definite when the Cake decides: `true` only when it gives exactly the outcome, reason, `observed` and
 * `publish_time` stored, `false` otherwise, and `false` when no Cake reads (a Cake lives as long as its campaign:
 * `cake_release` needs the campaign gone). A void the Cake does not give was a signer's (the team's two, the admin's
 * review stage, the creator's cancel, a team-chosen `MissedWindow` or `StaleFeed`): nothing was read to record it, so
 * `consistent` and `matches` are `null`, as on every kind, and the note names what the Cake gives.
 */
import type { Campaign } from "./accounts";
import { cakeAgrees, cakeDecision, viewCake } from "./cake";
import { Outcome, VoidReason } from "./constants";

/** What the arm adds to the result's common part (recheck.ts `Recheck`, kept apart: no import cycle). */
export type CakeRecheck = {
  account: string;
  field: string;
  reread: bigint | null;
  matches: boolean | null;
  consistent: boolean | null;
  note: string;
};

export function recheckCake<B extends object>(
  c: Pick<Campaign, "outcome" | "voidReason" | "observedValue" | "publishTime">,
  base: B,
  metric: string,
  raw: { owner: string; data: Uint8Array } | null,
): B & CakeRecheck {
  const cake = raw ? attempt(() => viewCake(raw)) : null;
  const d = cake ? cakeDecision(cake) : null;
  const reread = d?.decided ? d.observed : null;
  const same = { ...base, account: metric, field: "winners", reread };
  // A void the Cake does not give was a signer's (team, admin or creator): nothing was read to record it.
  if (c.outcome === Outcome.Void && !cakeAgrees(c, cake)) {
    const gave = !d ? "no Cake reads here" : !d.decided ? "the Cake is not decided" : `the Cake gives ${GIVES(d)}`;
    const note = `voided (${VoidReason[c.voidReason]}) by a signer, not by the Cake: ${gave}`;
    return { ...same, matches: null, consistent: null, note };
  }
  const note = cake
    ? "the Cake's winning answers, one bit each: no measured value"
    : "the Cake does not read as one here";
  const matches = reread === null ? null : reread === c.observedValue;
  return { ...same, matches, consistent: cakeAgrees(c, cake), note };
}

/** What a decided Cake gives, without YES or NO (kind 19 names its answers). */
const GIVES = (d: { outcome: Outcome; voidReason: VoidReason }) =>
  d.outcome === Outcome.Void
    ? `a void (${VoidReason[d.voidReason]})`
    : d.outcome === Outcome.Yes
      ? "its first answer"
      : "its second answer";

/** `read()`, or `null` when the account does not read as a Cake. */
function attempt<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}
