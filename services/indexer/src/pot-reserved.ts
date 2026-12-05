/**
 * Purpose: a pot's held payouts in the indexer (QUESTION-FORMATS-SPEC 1.0.5 section 4.2; Sprint 50 pass 2, lane qs).
 *          The program holds a payout back (`PayoutReserved`, event 40, USDC) when the recipient's token account cannot
 *          take it, and a pot's settlement does the same: the event names the pot in its `campaign` field and takes the
 *          pot's next `seq`, so it is one of the pot's own events (a pot opens no campaign, and a hole in its `seq`
 *          would be read as a missing event for good). The writer tells a pot's by the `PotOpened` stored for the address
 *          or found in the same transaction; a pot opened after its reserve was stored (a listing out of order) takes it
 *          back when its `PotOpened` is written (`adoptReserved`).
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the second pass)
 */
import type { Database } from "bun:sqlite";
import type { BrotEvent } from "@brot/sdk/read";

/** The addresses named by `events`' `PayoutReserved` that are pots. */
export function reservedPots(db: Database, events: readonly BrotEvent[]): Set<string> {
  const here = new Set<string>();
  for (const e of events) if (e.name === "PotOpened") here.add(e.data.pot);
  const stored = db.query("SELECT 1 FROM events WHERE name = 'PotOpened' AND subject = ? LIMIT 1");
  const pots = new Set<string>();
  for (const e of events)
    if (e.name === "PayoutReserved" && (here.has(e.data.campaign) || stored.get(e.data.campaign) !== null))
      pots.add(e.data.campaign);
  return pots;
}

/** The reserves already stored for `pot` under no pot (its opening came after them): they join its record. */
export function adoptReserved(db: Database, pot: string): void {
  db.run(
    "UPDATE events SET subject = ?, campaign = NULL WHERE name = 'PayoutReserved' AND campaign = ? AND subject IS NULL",
    [pot, pot],
  );
}
