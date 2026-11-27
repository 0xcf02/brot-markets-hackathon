/**
 * Purpose: the win rules of a listed pot (QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 7.9; Sprint 50), split from ./list-model.ts in
 *          Sprint 52's fix round to keep both under 200 lines: a demonstration (or a pot the indexer cannot tell about) is never on a win
 *          surface, and a wallet's row is a win only when every answer it is on won and it came out ahead. Pure.
 * Version: 0.1.0
 * Sprint:  50 (lane qw); 52
 */
import type { PotWalletRow } from "@brot/sdk/schemas";

/** A pot belongs on a win surface only when the indexer says it is no demonstration (§7.9): `false`, never `null`. */
export const onWinSurface = (p: { house_demo?: boolean | null }): boolean => p.house_demo === false;

/**
 * A wallet's row: it won when every answer it is on is a winning one (a hedge never scores, §7.6) and it came out ahead (the
 * notification's rule: a late entry on the right answer can be paid less than it put in). A pot that settled one-sided
 * (every entry on one answer, so everyone is paid back less the fee) was nobody's win.
 */
export function walletWon(row: PotWalletRow): boolean {
  const winners = row.winners ?? [];
  return (
    row.settled &&
    row.net !== null &&
    row.net !== undefined &&
    BigInt(row.net) > 0n &&
    row.settle_mode !== "OneSided" &&
    winners.length > 0 &&
    row.answers.length > 0 &&
    row.answers.every((a) => winners.includes(a.answer))
  );
}
