/**
 * Purpose: the totals of "My entries", per currency (37b, FD 2026-10-31): what the wallet received, from its
 *          settlement events, and what the program still owes it, from its rows; a campaign's USDC units never added
 *          to another's lamports. Moved out of model.ts on 2026-11-14, unchanged, when the rows grew the dashboard's
 *          fields; model.ts re-exports `perCurrency`.
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states); 37b
 */
import type { Money } from "../usdc/money";
import type { Row } from "./model";
import { totalOf, type Received } from "./received";

/** What the program still owes this wallet in one row: its entry, its 1% (due or reserved), the prize not yet sent. */
export function waitingIn(r: Row): bigint {
  const entry = r.payout.kind === "owed" ? r.payout.amount : 0n;
  const share = r.opener?.share;
  const shareOwed = share && (share.status === "due" || share.status === "reserved") ? share.amount : 0n;
  const prize = r.opener && !r.opener.prizeSent ? r.opener.prizeBack + r.opener.openingFeeBack : 0n;
  return entry + shareOwed + prize;
}

/** What was received and what waits, per currency: a campaign's units never added to another's lamports (37b, FD 2026-10-31). */
export function perCurrency(rows: readonly Row[], byCampaign: ReadonlyMap<string, Received>) {
  const money = new Map(rows.map((r) => [r.campaign, r.money ?? "SOL"]));
  const received = (m: Money) =>
    [...byCampaign].filter(([c]) => (money.get(c) ?? "SOL") === m).reduce((sum, [, r]) => sum + totalOf(r), 0n);
  const waiting = (m: Money) => rows.filter((r) => (r.money ?? "SOL") === m).reduce((sum, r) => sum + waitingIn(r), 0n);
  return {
    sol: { received: received("SOL"), waiting: waiting("SOL") },
    usdc: { received: received("USDC"), waiting: waiting("USDC") },
  };
}
