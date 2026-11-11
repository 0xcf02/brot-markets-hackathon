/**
 * Purpose: a creator's USDC campaigns counted apart in "My campaigns" (Sprint 37b's fix round; FD 2026-10-31, Ronaldo:
 *          every amount in its campaign's currency, totals kept per currency, never summed across): the entries into
 *          them and the creator's share received and waiting, all in USDC units. The page's other figures and its
 *          charts count SOL campaigns only.
 * Version: 0.0.1
 * Sprint:  37b (the fix round)
 */
import type { Row } from "@/features/my-entries/model";
import { creatorView } from "./model";

export type UsdcFigures = { campaigns: number; entries: bigint; shareReceived: bigint; shareWaiting: bigint };

/** The figures of the USDC campaigns this wallet opened; `campaigns` 0 when it opened none. */
export function usdcFigures(rows: readonly Row[]): UsdcFigures {
  const view = creatorView({ rows: rows.filter((r) => r.money === "USDC") });
  const mine = [...view.live, ...view.answered];
  return { campaigns: mine.length, entries: view.entries, shareReceived: view.shareReceived, shareWaiting: view.shareWaiting };
}
