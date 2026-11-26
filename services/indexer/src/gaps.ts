/**
 * Purpose: whether a campaign address's rows are complete (Sprint 08's `gapIn`, moved out of project.ts in Sprint 46's
 *          fix round): an opening misses an event when its `seq`s are not 0, 1, 2…, or when it has no `CampaignOpened`.
 *          Since the fix round a hole that an event the indexer skipped fills (db/skipped.ts: an unknown event naming
 *          this campaign and that `seq` at the conventional place, inside the opening's span of the chain) is
 *          explained, and closed: no listing can fill it, and the release that knows the event reads it again. A
 *          campaign an undecodable event froze is never complete, so its rows and its bakers' statements are held
 *          (the ledger's `NotComplete`), but it is not re-listed either: `relistable` says which gaps a listing can help.
 *          A gap's listing that finds nothing to queue is repeated on a back-off (`createRelist`: 15 s, doubling to
 *          6 hours [PROP]), never once per refresh; one that queued something is repeated at the next refresh.
 *          Since Sprint 47's fix round (coordinator L7), a kind 19 Cake's own events are checked the same way, per
 *          generation (each from its `CakeCreated`, `seq` 0): a hole lists the Cake's own signatures again. Since Sprint
 *          50, a pot's events (and its Cake's, which share its `seq`) are checked per opening, from its `PotOpened`.
 * Version: 0.3.1 (Sprint 50's fix round: an event after a pot's close, or a `seq` twice, is a missing opening; no spread of the `seq`s; 0.3.0, Sprint 50: the pot's holes; 0.2.0, Sprint 47's fix round: the Cake's holes; 0.1.0, Sprint 46)
 * Sprint:  08 (indexer, API, relay and points); 46 (lane qs, the fix round; red team M4, H2); 47 (lane qs); 50
 */
import type { Store } from "./db/store";
import { isFrozen, skippedSeqs } from "./db/skipped";
import { POT_EVENTS, POT_SHARED } from "./pot-events";

type Row = { opening: number; seq: number; name: string; slot: number; ord: number };
const before = (a: { slot: number; ord: number }, b: { slot: number; ord: number }) =>
  a.slot < b.slot || (a.slot === b.slot && a.ord < b.ord);

/** Whether a Cake's stored events (`subject` the Cake) miss a `seq` in a generation; false for any other address. */
function cakeHole(store: Store, cake: string): boolean {
  const rows = store.db
    .query(
      `SELECT name, seq FROM events WHERE subject = ? AND name IN ('CakeCreated', 'CakeRecorded', 'CakeResolved')
       ORDER BY slot, ord, ix_index, inner_index`,
    )
    .all(cake) as { name: string; seq: number | null }[];
  if (rows.length === 0) return false;
  if (rows[0]!.name !== "CakeCreated") return true;
  let seqs = new Set<number>();
  const holed = () => [...seqs].some((_, i) => !seqs.has(i)) || (seqs.size > 0 && !seqs.has(0));
  for (const r of rows) {
    if (r.name === "CakeCreated") {
      if (holed()) return true;
      seqs = new Set();
    }
    if (r.seq !== null) seqs.add(r.seq);
  }
  return holed();
}

const POT_NAMES = [...POT_EVENTS, ...POT_SHARED, "CakeRecorded", "CakeResolved"].map((n) => `'${n}'`).join(", ");

/**
 * Whether a pot address's stored events (`subject` the pot: its own and its Cake's, which share its `seq`) miss a
 * `seq` in an opening, split at each `PotOpened`, a hole a skipped event fills explained; null when the address holds
 * no pot event of its own (then it may be a kind 19 Cake).
 */
function potHole(store: Store, pot: string): boolean | null {
  const rows = store.db
    .query(
      `SELECT name, seq, slot, ord FROM events WHERE subject = ? AND name IN (${POT_NAMES})
       ORDER BY slot, ord, ix_index, inner_index`,
    )
    .all(pot) as { name: string; seq: number | null; slot: number; ord: number }[];
  if (!rows.some((r) => POT_EVENTS.includes(r.name as never))) return null;
  if (rows[0]!.name !== "PotOpened") return true;
  const skipped = skippedSeqs(store.db, pot);
  const spans: (typeof rows)[] = [];
  for (const r of rows) r.name === "PotOpened" ? spans.push([r]) : spans[spans.length - 1]!.push(r);
  return spans.some((span, i) => {
    const start = span[0]!;
    const next = spans[i + 1]?.[0];
    // An event after the opening's `PotClosed`, or one `seq` twice, is a later opening whose `PotOpened` is missing.
    const closed = span.findIndex((r) => r.name === "PotClosed");
    const own = span.flatMap((r) => (r.seq === null ? [] : [r.seq]));
    if ((closed >= 0 && closed < span.length - 1) || new Set(own).size !== own.length) return true;
    const seqs = new Set(span.map((r) => r.seq));
    for (const s of skipped) if (!before(s, start) && (!next || before(s, next))) seqs.add(s.seq);
    let top = -1;
    for (const s of seqs) if (s !== null && s > top) top = s;
    for (let seq = 0; seq <= top; seq++) if (!seqs.has(seq)) return true;
    return false;
  });
}

/** Every pot address the file holds an event of, for the ingest's first gap check after a start. */
export const potsIn = (store: Store): string[] =>
  (
    store.db
      .query(`SELECT DISTINCT subject FROM events WHERE subject IS NOT NULL AND name IN (${POT_NAMES})`)
      .all() as { subject: string }[]
  ).map((r) => r.subject);

/** Whether some opening of `address` has a hole no skipped event explains (or, for a Cake or a pot, in its own events). */
function unexplained(store: Store, address: string): boolean {
  const rows = store.db
    .query("SELECT opening, seq, name, slot, ord FROM events WHERE campaign = ? ORDER BY opening, seq")
    .all(address) as Row[];
  if (rows.length === 0) return potHole(store, address) ?? cakeHole(store, address);
  if (rows[0]!.opening === 0) return true;
  const skipped = skippedSeqs(store.db, address);
  const openings = [...new Set(rows.map((r) => r.opening))];
  for (const [i, opening] of openings.entries()) {
    const own = rows.filter((r) => r.opening === opening);
    if (own[0]!.name !== "CampaignOpened" || own[0]!.seq !== 0) return true;
    const start = own[0]!;
    const next = rows.find((r) => r.opening === openings[i + 1] && r.name === "CampaignOpened");
    const seqs = new Set(own.map((r) => r.seq));
    for (const s of skipped) if (!before(s, start) && (next === undefined || before(s, next))) seqs.add(s.seq);
    let top = -1;
    for (const s of seqs) if (s > top) top = s;
    for (let seq = 0; seq <= top; seq++) if (!seqs.has(seq)) return true;
  }
  return false;
}

/** Whether an opening of the address misses an event no skipped event explains, or an undecodable one froze it. */
export const gapIn = (store: Store, address: string): boolean =>
  isFrozen(store.db, address) || unexplained(store, address);

/** Whether a listing of the address's own signatures could close its gap: not frozen, and a hole left unexplained. */
export const relistable = (store: Store, address: string): boolean =>
  !isFrozen(store.db, address) && unexplained(store, address);

/** [PROP] The first wait before a gap's listing is repeated, doubling to the ingest's `gapMaxMs` (6 hours). */
export const GAP_FIRST_MS = 15_000;

/** Each gap's listing back-off: its last wait and when it is due again. */
export function createRelist(now: () => number, gapMaxMs: number) {
  const waits = new Map<string, { delayMs: number; nextAt: number }>();
  return {
    due: (at: string) => (waits.get(at)?.nextAt ?? 0) <= now(),
    /** After a listing: queued something, due at the next refresh; found nothing, the wait doubles. */
    listed(at: string, queued: number) {
      if (queued > 0) return void waits.delete(at);
      const last = waits.get(at)?.delayMs;
      const delayMs = last === undefined ? GAP_FIRST_MS : Math.min(gapMaxMs, last * 2);
      waits.set(at, { delayMs, nextAt: now() + delayMs });
    },
    /** Forgets the gaps that closed. */
    keep(open: ReadonlySet<string>) {
      for (const at of waits.keys()) if (!open.has(at)) waits.delete(at);
    },
  };
}
