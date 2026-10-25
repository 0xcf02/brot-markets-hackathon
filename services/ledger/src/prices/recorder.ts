/**
 * Purpose: the price ledger's recorder (V5-PROGRAM-SPEC 1.0 §9.2; Sprint 31): at a fixed cadence (LEDGER_PRICE_POLL_MS,
 *          the service's loop), one read of SOL/USD from its source (sources.ts), kept once per publish time
 *          (`INSERT OR IGNORE`: a price the account has not rewritten since is not stored twice) with its source, posted
 *          slot and the time it was read; and a person's price for a gap (`addManualPrice`: a named source and a note,
 *          never a guess the code makes). A failed or refused read stores nothing and is named for `/healthz`. The
 *          chain cannot give back an account's past bytes, so a gap the recorder missed stays a gap unless Hermes, with
 *          its key, gives that publish time, or a person adds it; valuation.ts holds what it cannot price.
 * Version: 0.0.1
 * Sprint:  31 (the price ledger)
 */
import { isRefusal } from "@brot/sdk/read";

import type { Store } from "../store";
import { PriceRefused, type PriceRow, type PriceSource } from "./sources";

export type RecorderState = {
  source: string;
  lastReadAt: number | null;
  lastPublishTime: string | null;
  lastError: string | null;
  written: number;
};

/** Writes one price row; true when it was new. */
export function storePrice(ledger: Store, row: PriceRow, readAt: number): boolean {
  return (
    ledger.db.run(
      `INSERT OR IGNORE INTO sol_usd (publish_time, price, conf, exponent, source, posted_slot, read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        ...[Number(row.publishTime), row.price.toString(), row.conf.toString(), row.exponent, row.source],
        ...[row.postedSlot === null ? null : Number(row.postedSlot), readAt],
      ],
    ).changes > 0
  );
}

export function createPriceRecorder(
  ledger: Store,
  source: PriceSource,
  now: () => number = () => Math.floor(Date.now() / 1_000),
) {
  const state: RecorderState = {
    source: source.name,
    lastReadAt: null,
    lastPublishTime: null,
    lastError: null,
    written: 0,
  };
  return {
    state: () => ({ ...state }),
    /** One read; never throws: a failure is kept by its name. */
    async record(): Promise<{ written: boolean; error: string | null }> {
      try {
        const row = await source.latest();
        const written = storePrice(ledger, row, now());
        Object.assign(state, { lastReadAt: now(), lastPublishTime: row.publishTime.toString(), lastError: null });
        if (written) state.written += 1;
        return { written, error: null };
      } catch (caught) {
        // Only a name: the SDK's refusal (a wrong owner, layout, feed), a refusal's own message (it names no URL or
        // key), or the error's class name, never a message an RPC or a fetch wrote.
        state.lastError = isRefusal(caught)
          ? caught.errorName
          : caught instanceof PriceRefused
            ? `PriceRefused: ${caught.message}`
            : caught instanceof Error
              ? caught.name
              : "Error";
        return { written: false, error: state.lastError };
      }
    },
  };
}

/** A person's price for a gap, from a named source; refused over a recorded or already added one. */
export function addManualPrice(
  ledger: Store,
  p: {
    publishTime: number;
    price: bigint;
    exponent: number;
    source: string;
    note: string;
    addedBy: string;
    addedAt: number;
  },
): void {
  if (p.price <= 0n) throw new RangeError("a price must be positive");
  if (!p.source.trim() || !p.note.trim() || !p.addedBy.trim())
    throw new RangeError("a manual price needs its source, a note and who added it");
  if (ledger.db.query("SELECT 1 FROM sol_usd WHERE publish_time = ?").get(p.publishTime))
    throw new RangeError("the recorder holds a price at that publish time");
  ledger.db.run(
    `INSERT INTO manual_prices (publish_time, price, exponent, source, note, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [p.publishTime, p.price.toString(), p.exponent, p.source, p.note, p.addedBy, p.addedAt],
  );
}
