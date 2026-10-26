/**
 * Purpose: one signature written by the ingest (proposal §2.7; Sprint 08 DoD; moved out of ingest.ts in Sprint 31):
 *          in one SQLite transaction, its events `INSERT OR IGNORE` on (signature, ix_index, inner_index), each with its
 *          campaign, `seq` and, since Sprint 31, the record it belongs to (`subject`: a creator's credits, a voucher);
 *          its own state, the processing checkpoint; then the projections of every campaign it touches (project.ts)
 *          and of every record (project-records.ts), campaigns first, so a `VoucherUsed` knows its opening.
 * Version: 0.1.0
 * Sprint:  08 (indexer, API, relay and points); 31 (indexer v3)
 */
import { decodeTransactionEvents, eventCampaign, eventSeq, type RpcTransaction } from "@brot/sdk/read";

import { jsonOf, rawOf } from "./codec";
import type { Store } from "./db/store";
import { projectAddress } from "./project";
import { projectSubject, subjectOf, type Subject } from "./project-records";

export type Pending = { signature: string; slot: number; ord: number; tries: number };

/** A writer over `store`; each call writes one signature and returns the campaigns it touched. */
export function signatureWriter(store: Store) {
  const insertEvent = store.db.prepare(
    `INSERT OR IGNORE INTO events (signature, ix_index, inner_index, slot, ord, block_time, name, campaign, seq, subject,
       data, raw) VALUES ($signature, $ix, $inner, $slot, $ord, $time, $name, $campaign, $seq, $subject, $data, $raw)`,
  );
  return function write(p: Pending, tx: RpcTransaction): Set<string> {
    const events = decodeTransactionEvents(tx);
    const touched = new Set<string>();
    const subjects = new Map<string, Subject>();
    store.tx(() => {
      for (const e of events) {
        const [campaign, seq, subject] = [eventCampaign(e), eventSeq(e), subjectOf(e)];
        const [ix, inner] = [Number(e.key.ixIndex), Number(e.key.innerIndex)];
        insertEvent.run({
          ...{ signature: p.signature, ix, inner, slot: Number(e.slot), ord: p.ord, name: e.name, campaign },
          ...{ time: e.blockTime === null ? null : Number(e.blockTime), seq: seq === null ? null : Number(seq) },
          ...{ subject: subject?.key ?? null, data: jsonOf(e.data), raw: rawOf(tx, ix, inner) },
        } as never);
        if (campaign !== null) touched.add(campaign);
        if (subject !== null) subjects.set(`${subject.kind}:${subject.key}`, subject);
      }
      store.db.run("UPDATE signatures SET state = 'done', tries = ? WHERE signature = ?", [p.tries, p.signature]);
      for (const at of touched) projectAddress(store, at);
      for (const subject of subjects.values()) projectSubject(store, subject);
    });
    return touched;
  };
}
