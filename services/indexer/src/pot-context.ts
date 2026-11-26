/**
 * Purpose: what the pot events do not carry and the indexer's tables do (Sprint 50, lane qs, the fix round; ORCH
 *          2026-11-25, A and B), as the context pot-points.ts takes: whether an opening is a house demonstration
 *          (`pots.house_demo`: true, false, or null when the indexer cannot tell, which counts as "maybe") and whether
 *          its opener can move the question (a subject read from anything but a Pyth price or the Clock, from the
 *          verified names; with no names, unknown, and the opener scores as a campaign's creator does whose opening
 *          was never read). An older file without the tables gives the empty context.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { hasPots } from "./api/pots";
import type { Store } from "./db/store";
import type { PotContext } from "./pot-points";

/** The sources nobody who opens a question can move (the SDK's `creatorCanControl`: a Pyth price and the Clock). */
const NOT_MOVED_BY_THE_OPENER = new Set(["PythPrice", "Clock"]);

export function potContext(store: Store): PotContext {
  if (!hasPots(store.db)) return {};
  const rows = store.db.query("SELECT pot, opening, house_demo, names FROM pots").all() as {
    pot: string;
    opening: number;
    house_demo: number | null;
    names: string | null;
  }[];
  const by = new Map(rows.map((r) => [`${r.pot}#${r.opening}`, r]));
  return {
    demo: (pot, n) => {
      const row = by.get(`${pot}#${n}`);
      return row === undefined || row.house_demo === null ? null : row.house_demo === 1;
    },
    openerControls: (pot, n) => {
      const names = by.get(`${pot}#${n}`)?.names;
      if (!names) return false;
      const subjects = (JSON.parse(names) as { subjects: { source: string }[] }).subjects;
      return subjects.some((s) => !NOT_MOVED_BY_THE_OPENER.has(s.source));
    },
  };
}
