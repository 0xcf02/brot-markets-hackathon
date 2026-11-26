/**
 * Purpose: the projection of one pot address (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 7.6, 7.9 and 9; Sprint 50, lane
 *          qs), rebuilt from its stored events each time one of them lands, as a campaign's is (project.ts), but only from
 *          the opening the new event belongs to (`from`: the place of the earliest event the write stored): the rows of
 *          the openings before it are left alone and their events are not read again, so a question opened again and again
 *          at one address pays for its own opening, never for every earlier one (the fix round, red team RT-5). The
 *          events stored under the address (`events.subject`: the pot's own and its Cake's `CakeRecorded` and
 *          `CakeResolved`, pot-events.ts) split into openings at each `PotOpened` (a closed pot's address is opened again
 *          by the same question), each opening's events in `seq` order folded (pot-fold.ts) into its `pots` row (the
 *          summary columns, its names when the kept opening rebuilds the event's content hash, pot-names.ts, and the rest
 *          of the route's answer as JSON, pot-detail.ts), its `pot_entries` and its Crumbs inputs (crumbs-pot.ts, in
 *          `crumbs_inputs` under the pot's address). `house_demo` is `false` on a paid or credit pot, and on a house pot
 *          `true` when its kept `house_pot_open` names an operator key (section 7.9: only then is it a demonstration) and
 *          `null` when no opening is kept: "maybe a demonstration", which earns nothing. A hole in an opening's `seq`
 *          that a skipped event fills is explained (db/skipped.ts), as a campaign's. Runs inside the ingest's transaction.
 *          Since Sprint 51 the row also holds `review_ends_at`, the end of the review window the pot copied.
 * Version: 0.3.0 (Sprint 51: `review_ends_at`; 0.2.0, the fix round: only the opening the event belongs to; an event
 *          after a close with no `PotOpened` is never folded into the opening before it, RT-2; 0.1.0)
 * Sprint:  50 (lane qs: the pot); 51
 */
import { Currency, Origin, SubjectSource, Tier, type Cluster } from "@brot/sdk/read";

import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import { potCrumbs } from "./crumbs-pot";
import type { Store } from "./db/store";
import { skippedSeqs } from "./db/skipped";
import { decodeOpening, storedPotOpen, verifiedAsk } from "./pot-content";
import { detailOf } from "./pot-detail";
import { potSeq } from "./pot-events";
import { foldPot, modeOf, phaseOf, voidOf, winnersOf, type Facts, type Placed } from "./pot-fold";
import { namesOf } from "./pot-names";
import { pendingOf } from "./pot-pending";
import { bookClosesOf } from "./pot-view";
import { inserter } from "./project";

type Stored = StoredEvent & { ord: number };
const before = (a: { slot: number; ord: number }, b: { slot: number; ord: number }) =>
  a.slot < b.slot || (a.slot === b.slot && a.ord < b.ord);

/**
 * The address's events split at each `PotOpened`, each opening's in `seq` order; events before the first are dropped, and
 * so are the ones after an opening's `PotClosed` until the next `PotOpened`: they belong to an opening whose `PotOpened`
 * was never stored (the gap check says so, gaps.ts), and are never folded into the one before it.
 */
function openingsOf(rows: readonly Stored[]): { events: Placed[]; start: Stored }[] {
  const out: { events: Placed[]; start: Stored }[] = [];
  let closed = true;
  for (const row of rows) {
    const event = revive(row);
    if (event.name === "PotOpened") {
      closed = false;
      out.push({ events: [], start: row });
    }
    if (closed) continue;
    const placed = { event, place: [row.slot, row.ord, row.ix_index, row.inner_index] } as Placed;
    out[out.length - 1]?.events.push(placed);
    if (event.name === "PotClosed") closed = true;
  }
  for (const o of out)
    o.events.sort((a, b) => (potSeq(a.event) < potSeq(b.event) ? -1 : potSeq(a.event) > potSeq(b.event) ? 1 : 0));
  return out;
}

const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));

/** The first price record's exponent of subject 0, when a record is stored. */
const exponentOf = (f: Facts): number | null => {
  const first = f.recorded.find((d) => (d.subjects & 1) === 1 && d.what <= 1);
  return first === undefined ? null : first.exponents[0]!;
};

/** Where an event sits in the chain: its slot and the listing's place. */
export type At = { slot: number; ord: number };

/**
 * Rewrites the rows the pot address's events project to, from the opening `from` falls in (every opening when it is
 * absent, or when it precedes the first `PotOpened`); the earlier openings' rows and events are not touched.
 */
export function projectPot(store: Store, pot: string, cluster: Cluster = "devnet", from?: At): void {
  const starts = store.db
    .query(
      "SELECT slot, ord FROM events WHERE subject = ? AND name = 'PotOpened' ORDER BY slot, ord, ix_index, inner_index",
    )
    .all(pot) as At[];
  const after = (a: At, b: At) => a.slot < b.slot || (a.slot === b.slot && a.ord <= b.ord);
  let base = 0;
  if (from !== undefined) starts.forEach((st, i) => void (after(st, from) && (base = i)));
  const first = starts[base];
  const rows = (
    first === undefined
      ? store.db
          .query(`SELECT ${STORED_EVENT}, ord FROM events WHERE subject = ? ORDER BY slot, ord, ix_index, inner_index`)
          .all(pot)
      : store.db
          .query(
            `SELECT ${STORED_EVENT}, ord FROM events WHERE subject = ? AND (slot > ? OR (slot = ? AND ord >= ?))
             ORDER BY slot, ord, ix_index, inner_index`,
          )
          .all(pot, first.slot, first.slot, first.ord)
  ) as Stored[];
  const openings = openingsOf(rows);
  const skipped = skippedSeqs(store.db, pot);
  for (const t of ["pots", "pot_entries"]) store.db.run(`DELETE FROM ${t} WHERE pot = ? AND opening > ?`, [pot, base]);
  store.db.run("DELETE FROM crumbs_inputs WHERE campaign = ? AND opening > ?", [pot, base]);
  const [potRow, entryRow, crumbs] = [
    inserter(store, "pots"),
    inserter(store, "pot_entries"),
    inserter(store, "crumbs_inputs"),
  ];
  openings.forEach(({ events, start }, i) => {
    const next = openings[i + 1]?.start;
    const explained = new Set(skipped.filter((s) => !before(s, start) && (!next || before(s, next))).map((s) => s.seq));
    const f = foldPot(events, explained);
    if (f === null) return;
    const opening = base + i + 1;
    const c = f.opened;
    const key = f.openedEvent.key;
    const kept = storedPotOpen(store.db, key.signature, Number(key.ixIndex));
    const decoded = kept === null ? null : decodeOpening(kept);
    const verified =
      kept === null || decoded === null ? null : verifiedAsk(f.openedEvent, decoded, kept.accounts, cluster);
    const demo = c.origin !== Origin.House ? false : decoded?.operators ? decoded.operators.length > 0 : null;
    const names = verified ? namesOf(f.openedEvent, verified.ask, verified.subjects, exponentOf(f)) : null;
    const sources = (verified?.subjects ?? []).map((s) => s.source as SubjectSource | undefined);
    const winners = winnersOf(f);
    const wallets = new Set([...f.entries.values()].map((e) => e.baker)).size;
    const closed = f.closed?.at.event;
    const time = (n: bigint | null | undefined) => (n === null || n === undefined ? null : Number(n));
    potRow({
      ...{ pot, opening, cake: c.cake, complete: f.complete ? 1 : 0, opened_slot: Number(f.openedEvent.slot) },
      house_demo: demo === null ? null : demo ? 1 : 0,
      ...{
        origin: Origin[c.origin] ?? "unknown",
        tier: Tier[c.tier] ?? "unknown",
        currency: Currency[c.currency] ?? "unknown",
      },
      ...{ creator: c.opener, answer_count: c.answerCount, opens_at: Number(c.opensAt) },
      ...{ entries_close_at: Number(c.entriesCloseAt), deadline_at: Number(c.deadlineAt), phase: phaseOf(f) },
      ...{
        cancelled: f.cancelled ? 1 : 0,
        void_reason: voidOf(f),
        settle_mode: modeOf(f),
        winners: winners ? json(winners) : null,
      },
      ...{ wallets, prize_lamports: c.prizeLamports.toString(), resolved_at: time(f.resolved?.data.resolvedAt) },
      // The window the pot copied at its opening, from the resolution: the program's `review_ends_at` (cakes/pot_half.rs).
      review_ends_at: f.resolved ? Number(f.resolved.data.resolvedAt) + c.reviewWindowSecs : null,
      pending_fee: pendingOf(f), // Brot's fee waiting to move, once the snapshot is taken (pot-pending.ts)
      book_closes_at: verified ? Number(bookClosesOf(f) ?? 0) || null : null, // a race's book close, for the lists
      ...{
        closed_at: time(closed?.blockTime),
        closed_slot: time(closed?.slot),
        last_slot: Number(events[events.length - 1]!.event.slot),
      },
      ...{ names: names ? json(names) : null, pools: json(f.answers.map((a) => a.pool.toString())) },
      detail: json(detailOf(f, sources, verified?.ask ?? null)),
    });
    for (const e of f.entries.values())
      entryRow({
        ...{ pot, opening, baker: e.baker, answer: e.answer, amount: e.amount.toString(), turbo: e.turbo.toString() },
        ...{ voucher: e.voucher.toString(), joins: e.joins, first_slot: Number(e.first.event.slot) },
        ...{ first_signature: e.first.event.key.signature, first_ix: Number(e.first.event.key.ixIndex) },
        ...{
          first_inner: Number(e.first.event.key.innerIndex),
          last_slot: Number(e.lastSlot),
          settled: e.settled ? 1 : 0,
        },
        ...{ paid: e.settled?.paid.toString() ?? null, turbo_paid: e.settled?.turboPaid.toString() ?? null },
        ...{ net: e.settled?.net.toString() ?? null, settlement: e.settled?.key ?? null },
      });
    for (const row of potCrumbs(pot, opening, f, demo)) crumbs(row);
  });
}
