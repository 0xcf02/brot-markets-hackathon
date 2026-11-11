/**
 * Purpose: a record log's rows read back with the record each signed text carries (Sprint 32), for the registries that
 *          project their state from the log (bd/registry.ts, bd/sponsors.ts) and the exports (bd/private.ts): each row's
 *          place, kind, subject, signed time, body and signer, and when the ledger recorded it (`recorded_at`, its own
 *          clock, which a signer cannot set). A registry change takes effect `REGISTRY_DELAY` seconds after the ledger
 *          recorded it (the review: a record may be signed with a time up to 10 minutes back, `RECORD_MAX_AGE`, so a
 *          change effective at its signed time could move an amount a statement already counted, and a wallet change
 *          could pay one amount twice; ten minutes on top of the ledger's clock also covers a few seconds between it and
 *          the chain's block times) [PROP]. Reads only; every row was written by `appendRecord`, so each parses.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { RECORD_MAX_AGE, type RecordBody } from "./records";
import type { Store } from "./store";

/** Seconds after the ledger recorded a registry change before it takes effect [PROP]. */
export const REGISTRY_DELAY = RECORD_MAX_AGE;

export type RecordRow = {
  seq: number;
  kind: string;
  subject: string;
  at: number;
  recordedAt: number;
  /** When a registry change takes effect: the ledger's own time of it, plus `REGISTRY_DELAY`. */
  effectiveAt: number;
  body: unknown;
  signer: string;
};

/** The record a signed text carries, before its checks (`appendRecord` makes them): its lines after the first. */
export function recordOfText(message: string): RecordBody | null {
  try {
    const parsed = JSON.parse(message.slice(message.indexOf("\n") + 1)) as RecordBody;
    return parsed !== null && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** Every row of the log, in order, with its record's body and its effective time. */
export function readRecords(store: Store): RecordRow[] {
  const rows = store.db
    .query("SELECT seq, kind, subject, at, recorded_at, message, signer FROM records ORDER BY seq")
    .all() as {
    seq: number;
    kind: string;
    subject: string;
    at: number;
    recorded_at: number;
    message: string;
    signer: string;
  }[];
  return rows.map((r) => ({
    ...{ seq: r.seq, kind: r.kind, subject: r.subject, at: r.at, recordedAt: r.recorded_at },
    ...{ effectiveAt: r.recorded_at + REGISTRY_DELAY, body: recordOfText(r.message)?.body ?? null, signer: r.signer },
  }));
}
