/**
 * Purpose: the projection of one pot address (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 7.6, 7.9 and 9; Sprint 50, lane
 *          qs), rebuilt whole from its stored events each time one of them lands, as a campaign's is (project.ts): the
 *          events stored under the address (`events.subject`: the pot's own and its Cake's `CakeRecorded` and
 *          `CakeResolved`, pot-events.ts) split into openings at each `PotOpened` (a closed pot's address is opened again
 *          by the same question), each opening's events in `seq` order folded (pot-fold.ts) into its `pots` row (the
 *          summary columns, its names when the kept opening rebuilds the event's content hash, pot-names.ts, and the rest
 *          of the route's answer as JSON, pot-detail.ts), its `pot_entries` and its Crumbs inputs (crumbs-pot.ts, in
 *          `crumbs_inputs` under the pot's address). `house_demo` is `false` on a paid or credit pot, and on a house pot
 *          `true` when its kept `house_pot_open` names an operator key (section 7.9: only then is it a demonstration) and
 *          `null` when no opening is kept: "maybe a demonstration", which earns nothing. A hole in an opening's `seq`
 *          that a skipped event fills is explained (db/skipped.ts), as a campaign's. Runs inside the ingest's transaction.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot)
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
import { inserter } from "./project";

type Stored = StoredEvent & { ord: number };
const before = (a: { slot: number; ord: number }, b: { slot: number; ord: number }) =>
  a.slot < b.slot || (a.slot === b.slot && a.ord < b.ord);

/** The address's events split at each `PotOpened`, each opening's in `seq` order; events before the first are dropped. */
function openingsOf(rows: readonly Stored[]): { events: Placed[]; start: Stored }[] {
  const out: { events: Placed[]; start: Stored }[] = [];
  for (const row of rows) {
    const event = revive(row);
    if (event.name === "PotOpened") out.push({ events: [], start: row });
    const placed = { event, place: [row.slot, row.ord, row.ix_index, row.inner_index] } as Placed;
    out[out.length - 1]?.events.push(placed);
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

/** Rewrites every row the pot address's events project to. */
export function projectPot(store: Store, pot: string, cluster: Cluster = "devnet"): void {
  const rows = store.db
    .query(`SELECT ${STORED_EVENT}, ord FROM events WHERE subject = ? ORDER BY slot, ord, ix_index, inner_index`)
    .all(pot) as Stored[];
  const openings = openingsOf(rows);
  const skipped = skippedSeqs(store.db, pot);
  for (const t of ["pots", "pot_entries"]) store.db.run(`DELETE FROM ${t} WHERE pot = ?`, [pot]);
  store.db.run("DELETE FROM crumbs_inputs WHERE campaign = ?", [pot]);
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
    const opening = i + 1;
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
      ...{
        closed_at: time(closed?.blockTime),
        closed_slot: time(closed?.slot),
        last_slot: Number(events[events.length - 1]!.event.slot),
      },
      ...{ names: names ? json(names) : null, pools: json(f.answers.map((a) => a.pool.toString())) },
      detail: json(detailOf(f, sources)),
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
        net: e.settled?.net.toString() ?? null,
      });
    for (const row of potCrumbs(pot, opening, f, demo)) crumbs(row);
  });
}
