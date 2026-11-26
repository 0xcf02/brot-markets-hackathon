/**
 * Purpose: the pot openings' two facts as the indexer decided them (`house_demo`, `opener_controls`), read from the
 *          indexer's `/api/v1/pot-openings` route on its loopback address after each snapshot, so the leaderboard gives a
 *          pot's point exactly as the indexer's `points` table does (QUESTION-FORMATS-SPEC 1.0.5 section 7.9 rule 6: a
 *          house demonstration earns no point anywhere; Sprint 51, lane qs, carried from Sprint 50's open items). Read as
 *          team-labels.ts reads the openings: paged, each page checked, a failed read keeps the last good context and
 *          names the error, never the URL. Until a first good read, or with the forwarding off, `current()` is `null`
 *          and the board keeps its older rule (a house pot a "maybe", a paid pot scoring), so nothing here is needed for
 *          the route to answer. `version()` grows when the facts change, so the board recomputes only then.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { potContextOf, type PotOpeningFacts } from "../../indexer/src/pot-context";
import type { PotContext } from "../../indexer/src/pot-points";

export type PotOpenings = {
  refresh(): Promise<void>;
  /** The context of the last good read, or null before one (and while the forwarding is off). */
  current(): PotContext | null;
  /** Grows by one each time a read changes the facts. */
  version(): number;
  lastError(): string | null;
};

export const POT_OPENINGS_PAGE = 1_000;
/** At most this many pages a refresh (a million openings): a runaway answer cannot hold the loop. */
const MAX_PAGES = 1_000;

/** One item as the route shapes it, or null when it does not read (the whole read then fails, nothing guessed). */
function factsOf(item: unknown): PotOpeningFacts | null {
  const i = item as Record<string, unknown> | null;
  if (typeof i?.pot !== "string" || !Number.isSafeInteger(i.opening)) return null;
  if (i.house_demo !== null && typeof i.house_demo !== "boolean") return null;
  if (typeof i.opener_controls !== "boolean") return null;
  return { pot: i.pot, opening: i.opening as number, houseDemo: i.house_demo, openerControls: i.opener_controls };
}

export function createPotOpenings(
  indexerUrl: string | null,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): PotOpenings {
  const get = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 2_500;
  let context: PotContext | null = null;
  let key = "";
  let version = 0;
  let error: string | null = indexerUrl === null ? "IndexerOff" : null;

  async function page(offset: number) {
    const url = `${indexerUrl}/api/v1/pot-openings?limit=${POT_OPENINGS_PAGE}&offset=${offset}`;
    const answer = await get(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!answer.ok) throw Object.assign(new Error(`status ${answer.status}`), { name: "IndexerStatus" });
    const body = (await answer.json()) as { total?: unknown; items?: unknown };
    if (!Number.isSafeInteger(body.total) || !Array.isArray(body.items)) throw new TypeError("PotOpeningsShape");
    const items = body.items.map(factsOf);
    if (items.some((f) => f === null)) throw new TypeError("PotOpeningsShape");
    return { total: body.total as number, items: items as PotOpeningFacts[] };
  }

  return {
    async refresh() {
      if (indexerUrl === null) return;
      try {
        const all: PotOpeningFacts[] = [];
        for (let n = 0, offset = 0; n < MAX_PAGES; n++) {
          const answer = await page(offset);
          all.push(...answer.items);
          offset += answer.items.length;
          if (answer.items.length === 0 || offset >= answer.total) break;
        }
        const next = JSON.stringify(all.map((o) => [o.pot, o.opening, o.houseDemo, o.openerControls]));
        if (next !== key || context === null) {
          key = next;
          context = potContextOf(all);
          version += 1;
        }
        error = null;
      } catch (caught) {
        // Only the error's name: a message could quote the indexer's address, and health is public.
        error = caught instanceof Error ? caught.name : "Error";
      }
    },
    current: () => context,
    version: () => version,
    lastError: () => error,
  };
}
