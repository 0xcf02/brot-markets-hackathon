/**
 * Purpose: one signature written by the ingest (proposal §2.7; Sprint 08 DoD; moved out of ingest.ts in Sprint 31):
 *          in one SQLite transaction, its events `INSERT OR IGNORE` on (signature, ix_index, inner_index), each with its
 *          campaign, `seq` and, since Sprint 31, the record it belongs to (`subject`: a creator's credits, a voucher);
 *          since Sprint 37, its USDC rows (token-moves.ts: each payout's destination read from the transaction's token
 *          transfers, each escrow release, each voucher loaded in USDC), found before the transaction since deriving an
 *          address is asynchronous; its own state, the processing checkpoint; then the projections of every campaign it
 *          touches (project.ts) and of every record (project-records.ts), campaigns first, so a `VoucherUsed` knows its
 *          opening.
 *          Since the fix round, a payout's `reserved` row is replaced by the latest one, and removed once it lands.
 *          Since Sprint 46 (lane qs), only the events the indexer's cluster knows are written: an event it does not
 *          know is skipped, never stored, and returned for the ingest to count and alert (keeper/src/unknown-events.ts;
 *          QUESTION-FORMATS-SPEC 1.0.2 sections 9 and 18). Since its fix round, every skipped event is recorded
 *          (db/skipped.ts), and a signature with an undecodable event writes nothing and freezes the campaigns it
 *          touches, the rest of the ingest going on (red team H2). Since Sprint 47, a kind 19 Cake's events are stored
 *          with no campaign and under their Cake (cakes.ts); a Cake event's campaign, for a freeze, is its `owner`.
 *          Since Sprint 48, a `CakeCreated`'s creating `cake_create` is kept beside it (cake-content.ts).
 *          Since Sprint 50, a pot's events, and its Cake's records and resolution, are stored under the pot
 *          (`events.subject`, pot-events.ts) and projected as a record (project-pot.ts), its creating `pot_open` kept beside
 *          its `PotOpened` (pot-content.ts), and the pot is listed as touched for the gap check (gaps.ts).
 * Version: 0.6.0 (Sprint 50: the pot; 0.5.1, Sprint 48: the Cake's creating instruction; 0.5.0, Sprint 47: the Cake's
 *          events; 0.4.0, the fix round: skipped events recorded, the undecodable parked;
 *          0.3.0, Sprint 46: unknown events skipped; 0.2.1, Sprint 37's fix round: one reserve row a payout; 0.2.0,
 *          Sprint 37: the USDC rows)
 * Sprint:  08 (indexer, API, relay and points); 31 (indexer v3); 37 (lane s37a); 46 (lane qs); 47 (lane qs); 48
 */
import type { Address } from "@solana/kit";
import {
  accountKeysOf,
  eventCampaign,
  eventSeq,
  potCakeAddress,
  type Cluster,
  type RpcTransaction,
} from "@brot/sdk/read";

import { readEvents, type AheadEvent, type UnknownEvent } from "../../keeper/src/unknown-events";
import { cakeCreateData } from "./cake-content";
import { campaignOf } from "./cake-events";
import { jsonOf, rawOf } from "./codec";
import { forgetSignature, recordSkipped } from "./db/skipped";
import type { Store } from "./db/store";
import { potOpenOf } from "./pot-content";
import { adoptReserved, reservedPots } from "./pot-reserved";
import { projectAddress } from "./project";
import { earliest, projectSubject, subjectOf, type Subject } from "./project-records";
import { tokenRows, type TokenRows } from "./token-moves";

export type Pending = { signature: string; slot: number; ord: number; tries: number };

/** `["pot_cake", owner]` of the owners seen, so each is derived once (bounded: a long run never grows it past this). */
const potCakeOf = new Map<string, string>();

/**
 * The Cake addresses of `events` that are a pot's Cake: a `CakeRecorded` or `CakeResolved` whose `cake` is
 * `["pot_cake", owner]` (a kind 19 Cake is `["cake", owner]`, and no address is both). Derived, never guessed.
 */
async function potCakesOf(events: readonly { name: string; data: unknown }[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const e of events) {
    if (e.name !== "CakeRecorded" && e.name !== "CakeResolved") continue;
    const { cake, owner } = e.data as { cake: string; owner: string };
    let derived = potCakeOf.get(owner);
    if (derived === undefined) {
      derived = await potCakeAddress(owner as Address);
      if (potCakeOf.size >= 10_000) potCakeOf.clear();
      potCakeOf.set(owner, derived);
    }
    if (derived === cake) found.add(cake);
  }
  return found;
}

/** Writes one transaction's USDC rows (token-moves.ts), each `INSERT OR IGNORE` on its key. */
function tokenWriter(store: Store) {
  const payout = store.db.prepare(
    `INSERT OR IGNORE INTO token_payouts (signature, ix_index, inner_index, role, source, recipient, mint, amount,
       destination, token_account, slot, ord, block_time) VALUES ($signature, $ix, $inner, $role, $source,
       $recipient, $mint, $amount, $destination, $account, $slot, $ord, $time)`,
  );
  const release = store.db.prepare(
    `INSERT OR IGNORE INTO escrow_releases (signature, ix_index, inner_index, escrow, source, recipient, mint,
       token_account, amount, rent_returned, slot, ord, block_time) VALUES ($signature, $ix, $inner, $escrow, $source,
       $recipient, $mint, $account, $amount, $rent, $slot, $ord, $time)`,
  );
  const load = store.db.prepare(
    `INSERT OR IGNORE INTO voucher_tokens (signature, ix_index, voucher, mint, amount, slot)
     VALUES ($signature, $ix, $voucher, $mint, $amount, $slot)`,
  );
  // A payout keeps one `reserved` row, the latest, until it lands (the fix round): no row per retried reserve.
  const unreserve = store.db.prepare(
    "DELETE FROM token_payouts WHERE destination = 'reserved' AND source = ? AND recipient = ? AND role = ?",
  );
  return (p: Pending, time: number | null, rows: TokenRows) => {
    const at = { signature: p.signature, slot: p.slot, ord: p.ord, time };
    for (const r of rows.payouts) {
      unreserve.run(r.source, r.recipient, r.role);
      payout.run({
        ...at,
        ...{ ix: r.ixIndex, inner: r.innerIndex, role: r.role, source: r.source, recipient: r.recipient },
        ...{ mint: r.mint, amount: r.amount, destination: r.destination, account: r.tokenAccount },
      } as never);
    }
    for (const e of rows.releases) {
      if (e.name !== "EscrowReleased") continue;
      const d = e.data;
      release.run({
        ...at,
        ...{ ix: Number(e.key.ixIndex), inner: Number(e.key.innerIndex), escrow: d.escrow, source: d.source },
        ...{ recipient: d.recipient, mint: d.mint, account: d.tokenAccount, amount: d.amount.toString() },
        rent: d.rentReturned.toString(),
      } as never);
    }
    for (const l of rows.loads) {
      const row = { signature: p.signature, ix: l.ixIndex, voucher: l.voucher, mint: l.mint, amount: l.amount };
      load.run({ ...row, slot: p.slot } as never);
    }
  };
}

/**
 * What one signature's write did: the campaigns it touched and the events it skipped as unknown; or, when an event of
 * it is undecodable (an enum value no variant names), nothing written and the campaigns it freezes (`frozen`).
 */
export type Written = {
  touched: Set<string>;
  unknown: UnknownEvent[];
  undecodable: UnknownEvent[];
  frozen: string[];
  /** Sprint 57: events stored that the build lacks (a mainnet indexer meeting an upgraded program); never on devnet. */
  ahead: AheadEvent[];
};

/** A writer over `store` for `cluster`'s build, with the Crumbs cutoff `netFrom`; each call writes one signature. */
export function signatureWriter(store: Store, cluster: Cluster = "devnet", netFrom: number | null = null) {
  const insertEvent = store.db.prepare(
    `INSERT OR IGNORE INTO events (signature, ix_index, inner_index, slot, ord, block_time, name, campaign, seq, subject,
       data, raw) VALUES ($signature, $ix, $inner, $slot, $ord, $time, $name, $campaign, $seq, $subject, $data, $raw)`,
  );
  const keepCakeCreate = store.db.prepare(
    "INSERT OR IGNORE INTO cake_contents (signature, ix_index, cake, data) VALUES (?, ?, ?, ?)",
  );
  const keepPotOpen = store.db.prepare(
    "INSERT OR IGNORE INTO pot_contents (signature, ix_index, pot, data, accounts) VALUES (?, ?, ?, ?, ?)",
  );
  const writeTokens = tokenWriter(store);
  return async function write(p: Pending, tx: RpcTransaction): Promise<Written> {
    const { events, unknown, undecodable, ahead } = readEvents(tx, cluster);
    if (undecodable.length > 0) {
      // The hard error stays the data's (section 15): nothing of this signature is written, and only the campaigns it
      // touches are frozen, its own events' and the undecodable ones' (their conventional campaign, trusted only when
      // it is an account of the transaction: an event that is not a campaign's freezes nothing).
      const keys = new Set(accountKeysOf(tx).map(String));
      const frozen = [...new Set([...events.map(campaignOf), ...undecodable.map((u) => u.campaign)])].filter(
        (c): c is string => c !== null && keys.has(c),
      );
      store.tx(() => recordSkipped(store.db, p, undecodable, frozen));
      return { touched: new Set(), unknown, undecodable, frozen, ahead: [] };
    }
    const tokens = await tokenRows(tx, events);
    const potCakes = await potCakesOf(events);
    const reserved = reservedPots(store.db, events);
    const touched = new Set<string>();
    const subjects = new Map<string, Subject>();
    store.tx(() => {
      forgetSignature(store.db, p.signature);
      recordSkipped(store.db, p, unknown);
      for (const e of events) {
        const [seq, subject] = [eventSeq(e), subjectOf(e, potCakes, reserved)];
        const campaign = subject?.kind === "pot" ? null : eventCampaign(e); // a pot's held payout names it as `campaign`
        const [ix, inner] = [Number(e.key.ixIndex), Number(e.key.innerIndex)];
        insertEvent.run({
          ...{ signature: p.signature, ix, inner, slot: Number(e.slot), ord: p.ord, name: e.name, campaign },
          ...{ time: e.blockTime === null ? null : Number(e.blockTime), seq: seq === null ? null : Number(seq) },
          ...{ subject: subject?.key ?? null, data: jsonOf(e.data), raw: rawOf(tx, ix, inner) },
        } as never);
        if (campaign !== null) touched.add(campaign);
        if (e.name === "PotOpened") adoptReserved(store.db, e.data.pot);
        // Sprint 47: a Cake's birth may make its campaign's opening a house demonstration (its Crumbs, project.ts).
        if (e.name === "CakeCreated") touched.add(e.data.owner);
        // Sprint 48: and its creating instruction is kept for the Cake route's content (cake-content.ts).
        const created = e.name === "CakeCreated" ? cakeCreateData(tx, ix) : null;
        if (created !== null) keepCakeCreate.run(p.signature, ix, (e.data as { cake: string }).cake, created);
        // Sprint 47's fix round (coordinator L7): the Cake itself, so a hole in its own events is re-listed.
        if (e.name === "CakeCreated" || e.name === "CakeRecorded" || e.name === "CakeResolved")
          touched.add(e.data.cake);
        // Sprint 50: a pot's creating instruction is kept for the pot route's names (pot-content.ts).
        const opening = e.name === "PotOpened" ? potOpenOf(tx, ix) : null;
        if (e.name === "PotOpened" && opening !== null)
          keepPotOpen.run(p.signature, ix, e.data.pot, opening.data, JSON.stringify(opening.accounts));
        if (subject !== null) {
          const [key, here] = [`${subject.kind}:${subject.key}`, { slot: Number(e.slot), ord: p.ord }];
          subjects.set(key, { ...subject, from: earliest(subjects.get(key)?.from, here) });
        }
      }
      const time = tx.blockTime === null || tx.blockTime === undefined ? null : Number(tx.blockTime);
      writeTokens(p, time, tokens);
      store.db.run("UPDATE signatures SET state = 'done', tries = ? WHERE signature = ?", [p.tries, p.signature]);
      for (const at of touched) projectAddress(store, at, netFrom);
      for (const subject of subjects.values()) projectSubject(store, subject, cluster);
    });
    // A pot is no campaign: it is projected as a subject, and only listed as touched for the ingest's gap check.
    for (const s of subjects.values()) if (s.kind === "pot") touched.add(s.key);
    return { touched, unknown, undecodable, frozen: [], ahead };
  };
}
