/**
 * Purpose: the creator's money in "My campaigns", move by move, from what "My entries" already read: each opening's
 *          cost (the row's `opening`, from the account or the opening event; a team opening costs nothing), and what
 *          came back to the wallet: its 1% (`CreatorShareSettled`, and a reserved 1% paid by the close, which has no
 *          event and is placed at the close with the amount close-share.ts read), and a refunded or voided pot's prize
 *          and opening fee (`PrizeSettled`). Rents are left out: deposits, back at the close. A move keeps its block
 *          time; without one it counts in the totals and in no period. When the indexer answered, its settlements and
 *          its moments stand for the campaigns it knows (no wait for the history); the history's events for the rest.
 * Version: 0.2.0 (the indexer's settlements and moments first; 0.1.0, the ledger)
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import type { DecodedEvent } from "@brot/sdk/read";

import type { Row } from "../my-entries/model";

export type Move = { at: bigint | null; kind: "opening" | "share" | "prize"; lamports: bigint };

/** What the indexer adds, when it answered (use-entries-by-time.ts): its moves and each campaign's moments. */
export type IndexedMoves = {
  moves: readonly Move[];
  byCampaign: ReadonlyMap<string, bigint>;
  openedAt: ReadonlyMap<string, bigint>;
  closedAt: ReadonlyMap<string, bigint>;
};

export function movesOf(
  wallet: string,
  rows: readonly Row[],
  events: readonly DecodedEvent[],
  paidAtClose: ReadonlyMap<string, bigint>,
  indexed: IndexedMoves | null = null,
): Move[] {
  const moves: Move[] = [];
  for (const row of rows) {
    if (row.isCreator && row.opening && row.opening.paid > 0n) {
      const at = indexed?.openedAt.get(row.campaign) ?? row.opening.at;
      moves.push({ at, kind: "opening", lamports: row.opening.paid });
    }
  }
  // The indexer's settlements for the campaigns it knows; the history's events for the rest.
  if (indexed) moves.push(...indexed.moves);
  const fromHistory = (campaign: string) => !indexed?.byCampaign.has(campaign);
  for (const e of events) {
    if (e.name === "CreatorShareSettled" && e.data.creator === wallet && fromHistory(e.data.campaign))
      moves.push({ at: e.blockTime, kind: "share", lamports: e.data.amount });
    else if (e.name === "PrizeSettled" && e.data.recipient === wallet && fromHistory(e.data.campaign)) {
      const lamports = e.data.prizeReturned + e.data.openingFeeReturned;
      if (lamports > 0n) moves.push({ at: e.blockTime, kind: "prize", lamports });
    } else if (e.name === "CampaignClosed" && e.data.rentPayer === wallet) {
      const share = paidAtClose.get(e.data.campaign);
      const at = indexed?.closedAt.get(e.data.campaign) ?? e.blockTime;
      if (share) moves.push({ at, kind: "share", lamports: share });
    }
  }
  return moves;
}

/** The sum of the moves of `kinds`. */
export const sumOf = (moves: readonly Move[], ...kinds: Move["kind"][]): bigint =>
  moves.reduce((sum, m) => (kinds.includes(m.kind) ? sum + m.lamports : sum), 0n);
