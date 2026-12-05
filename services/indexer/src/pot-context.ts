/**
 * Purpose: what the pot events do not carry and the indexer's tables do (Sprint 50, lane qs, the fix round; ORCH
 *          2026-11-25, A and B), as the context pot-points.ts takes: whether an opening is a house demonstration
 *          (`pots.house_demo`: true, false, or null when the indexer cannot tell, which counts as "maybe") and whether
 *          its opener can move the question (a subject read from anything but a Pyth price or the Clock, from the
 *          verified names; with no names, unknown, and the opener scores as a campaign's creator does whose opening
 *          was never read). An older file without the tables gives the empty context.
 *          Since Sprint 51 (lane qs), the two facts are also built from plain values (`potContextOf`), so the read API,
 *          which has no indexer file, builds the same context from the indexer's `pot-openings` route and the two
 *          boards give each wallet the same point.
 * Version: 0.2.0 (Sprint 51: `potContextOf`, `openerControlsOf`; 0.1.0)
 * Sprint:  50 (lane qs: the fix round); 51
 */
import { hasPots } from "./api/pots";
import type { Store } from "./db/store";
import type { PotContext } from "./pot-points";

/** The sources nobody who opens a question can move (the SDK's `creatorCanControl`: a Pyth price and the Clock). */
const NOT_MOVED_BY_THE_OPENER = new Set(["PythPrice", "Clock"]);

/** Whether the kept names (the `pots.names` JSON) read a source the opener could move; false with no names. */
export function openerControlsOf(names: string | null): boolean {
  if (!names) return false;
  try {
    const subjects = (JSON.parse(names) as { subjects: { source: string }[] }).subjects;
    return subjects.some((s) => !NOT_MOVED_BY_THE_OPENER.has(s.source));
  } catch {
    return false; // a names value that does not read is "no names": the opener scores, as with none kept
  }
}

/** One opening's two facts: `houseDemo` as `pots.house_demo` (null: maybe), `openerControls` as above. */
export type PotOpeningFacts = { pot: string; opening: number; houseDemo: boolean | null; openerControls: boolean };

/** The context from a list of openings; an opening not on the list is a "maybe" (the indexer holds no row for it). */
export function potContextOf(openings: readonly PotOpeningFacts[]): PotContext {
  const by = new Map(openings.map((o) => [`${o.pot}#${o.opening}`, o]));
  return {
    demo: (pot, n) => by.get(`${pot}#${n}`)?.houseDemo ?? null,
    openerControls: (pot, n) => by.get(`${pot}#${n}`)?.openerControls ?? false,
  };
}

/** Every opening the file holds, with the two facts, in (pot, opening) order; empty for a file with no pots' tables. */
export function potOpeningFacts(store: Store, page?: { limit: number; offset: number }): PotOpeningFacts[] {
  if (!hasPots(store.db)) return [];
  const tail = page ? " LIMIT ? OFFSET ?" : "";
  const rows = store.db
    .query(`SELECT pot, opening, house_demo, names FROM pots ORDER BY pot, opening${tail}`)
    .all(...(page ? [page.limit, page.offset] : [])) as {
    pot: string;
    opening: number;
    house_demo: number | null;
    names: string | null;
  }[];
  return rows.map((r) => ({
    ...{ pot: r.pot, opening: r.opening, houseDemo: r.house_demo === null ? null : r.house_demo === 1 },
    openerControls: openerControlsOf(r.names),
  }));
}

export function potContext(store: Store): PotContext {
  return hasPots(store.db) ? potContextOf(potOpeningFacts(store)) : {};
}
