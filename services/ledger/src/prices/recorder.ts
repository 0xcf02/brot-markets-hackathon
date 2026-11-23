/**
 * Purpose: the price ledger's recorder (V5-PROGRAM-SPEC 1.0 §9.2; Sprint 31): at a fixed cadence (LEDGER_PRICE_POLL_MS,
 *          the service's loop), one read of SOL/USD from its source (sources.ts), kept once per publish time
 *          (`INSERT OR IGNORE`: a price the account has not rewritten since is not stored twice) with its source, posted
 *          slot and the time it was read. A failed or refused read stores nothing and is named for /healthz. Since the
 *          fix round, the recorder is `stale` once `PRICE_STALE_SECONDS` (120 s) pass without a new row, from its start
 *          or its last new row: /healthz says so and the service writes an alert line (main.ts). The chain cannot give
 *          back an account's past bytes, so a gap the recorder missed stays a gap unless Hermes, with its key, gives
 *          that time (backfill.ts), or a person adds a price (manual.ts); valuation.ts holds what it cannot price.
 *          Since RPC round 3 (2026-11-23) a turn can be handed the account's bytes from a notification, stored through
 *          the source's own checks with no read (`record(given)`). Since the review each note is decoded on its own:
 *          a refused one is named (`noteRefused`) and the account read instead; the others are still stored.
 * Version: 0.2.0 (round 3: the bytes in hand; 0.1.0, the fix round: the stale state; the manual price moved to manual.ts)
 * Sprint:  31 (the price ledger); RPC round 3
 */
import { isRefusal } from "@brot/sdk/read";

import type { Store } from "../store";
import { PriceRefused, type PriceRow, type PriceSource } from "./sources";

/** An account's owner and bytes already in hand (round 3: a notification's, src/prices/wake.ts). */
export type GivenBytes = { owner: string; data: Uint8Array };

/** Without a new row for longer than this, the recorder is stale: the config's `entry_price_max_age` default. */
export const PRICE_STALE_SECONDS = 120;

export type RecorderState = {
  source: string;
  startedAt: number;
  lastReadAt: number | null;
  lastWrittenAt: number | null;
  lastPublishTime: string | null;
  lastError: string | null;
  written: number;
  stale: boolean;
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

/** A failure by its name only: the SDK's refusal, a refusal's own message (it names no URL or key), or a class name. */
export const failureName = (caught: unknown): string =>
  isRefusal(caught)
    ? caught.errorName
    : caught instanceof PriceRefused
      ? `PriceRefused: ${caught.message}`
      : caught instanceof Error
        ? caught.name
        : "Error";

export function createPriceRecorder(
  ledger: Store,
  source: PriceSource,
  now: () => number = () => Math.floor(Date.now() / 1_000),
) {
  const state = {
    source: source.name,
    startedAt: now(),
    lastReadAt: null as number | null,
    lastWrittenAt: null as number | null,
    lastPublishTime: null as string | null,
    lastError: null as string | null,
    written: 0,
  };
  const stale = () => now() - (state.lastWrittenAt ?? state.startedAt) > PRICE_STALE_SECONDS;
  return {
    state: (): RecorderState => ({ ...state, stale: stale() }),
    /**
     * One turn; never throws: a failure is kept by its name. With accounts in hand (round 3: a notification's, oldest
     * first) and a source that reads bytes (`fromAccount`), each is stored with no read; otherwise one read.
     */
    async record(
      given: readonly GivenBytes[] = [],
    ): Promise<{ written: boolean; error: string | null; stale: boolean; noteRefused?: string }> {
      // The review: each note on its own; a refused one is named, and the account is read instead.
      const rows: PriceRow[] = [];
      let noteRefused: string | null = null;
      if (source.fromAccount)
        for (const held of given)
          try {
            rows.push(source.fromAccount(held));
          } catch (caught) {
            noteRefused = failureName(caught);
          }
      const named = noteRefused === null ? {} : { noteRefused };
      try {
        if (rows.length === 0 || noteRefused !== null) rows.push(await source.latest());
        let written = false;
        for (const row of rows) {
          const fresh = storePrice(ledger, row, now());
          Object.assign(state, { lastReadAt: now(), lastPublishTime: row.publishTime.toString(), lastError: null });
          if (fresh) Object.assign(state, { written: state.written + 1, lastWrittenAt: now() });
          written ||= fresh;
        }
        return { written, error: null, stale: stale(), ...named };
      } catch (caught) {
        state.lastError = failureName(caught);
        return { written: false, error: state.lastError, stale: stale(), ...named };
      }
    },
  };
}
