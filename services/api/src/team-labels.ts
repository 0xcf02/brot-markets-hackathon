/**
 * Purpose: the team label of each live campaign, as the indexer decided it at the campaign's `CampaignOpened` against
 *          the team in use then (Sprint 31, carried from Sprint 23's review: services/indexer/src/team-at.ts), read from
 *          the indexer's openings route (`/api/v1/openings?closed=false`, paged, each page checked by its schema in
 *          @brot/sdk/schemas) on the indexer's loopback address, after each snapshot. A later team change never
 *          relabels an earlier campaign: the config's current team is never read for it. An opening is matched by its
 *          address, id and opening time, so a closed campaign's address carrying a new one is never labelled with the
 *          old one's word; one the indexer has not read yet has no label (null), and the API then labels from its
 *          origin alone (dto.ts). A failed read keeps the last good labels and names the error, never the URL.
 *          Since Sprint 49 (lane qs), from the same answer and with no other request, each opening's `cake`: what
 *          names a kind 19 campaign's answers (cake-names.ts checks it), and `house_demo`, matched the same way and kept
 *          or dropped with the labels; `null` for an opening without one. The schema does not name those two fields, so
 *          each parsed item gets them from the raw item that has its key (address, id, opening time), never from the
 *          item at its position (the fix round, red team L4); a key two raw items share has none.
 * Version: 0.2.0 (Sprint 49's fix round: `houseDemoOf`, pairing by key; 0.1.0, Sprint 49: `cakeOf`; 0.0.1)
 * Sprint:  31 (the API DTOs); 49 (lane qs)
 */
import { OpeningsSchema } from "@brot/sdk/schemas";

import { parseCakeNames, parseHouseDemo, type CakeNames } from "./cake-names";

export type TeamLabels = {
  refresh(): Promise<void>;
  /** The indexer's `creator_is_team` for that opening, or null when it has none. */
  labelOf(address: string, id: bigint, opensAt: bigint): boolean | null;
  /** The indexer's `cake` for that opening (kind 19's names), or null when it has none. */
  cakeOf(address: string, id: bigint, opensAt: bigint): CakeNames | null;
  /** The indexer's `house_demo` for that opening, or null when it cannot tell or has none. */
  houseDemoOf(address: string, id: bigint, opensAt: bigint): boolean | null;
  lastError(): string | null;
};

export const LABELS_PAGE = 1_000;
/** At most this many pages a refresh (a million live openings): a runaway answer cannot hold the loop. */
const MAX_PAGES = 1_000;

const keyOf = (address: string, id: string, opensAt: string) => `${address}:${id}:${opensAt}`;

/** What the schema does not name on an opening: the indexer's `cake` and `house_demo`, each checked. */
export type OpeningExtras = { cake: CakeNames | null; houseDemo: boolean | null };
const NONE: OpeningExtras = { cake: null, houseDemo: null };

/** The raw items' extras by their opening's key; a key two raw items share (ambiguous) has none. */
function extrasByKey(raw: unknown): Map<string, OpeningExtras> {
  const out = new Map<string, OpeningExtras>();
  const items = (raw as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return out;
  for (const r of items as (Record<string, unknown> | null)[]) {
    if (typeof r?.campaign !== "string" || typeof r.id !== "string" || typeof r.opens_at !== "string") continue;
    const key = keyOf(r.campaign, r.id, r.opens_at);
    const extras = out.has(key) ? NONE : { cake: parseCakeNames(r.cake), houseDemo: parseHouseDemo(r.house_demo) };
    out.set(key, extras);
  }
  return out;
}

/** The parsed items, each with the extras of the raw item that has its key: never by position. */
export function pairByKey<T extends { campaign: string; id: string; opens_at: string }>(
  parsed: readonly T[],
  raw: unknown,
): (OpeningExtras & { item: T })[] {
  const extras = extrasByKey(raw);
  return parsed.map((item) => ({ item, ...(extras.get(keyOf(item.campaign, item.id, item.opens_at)) ?? NONE) }));
}

export function createTeamLabels(
  indexerUrl: string | null,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): TeamLabels {
  const get = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 2_500;
  let labels = new Map<string, boolean>();
  let extras = new Map<string, OpeningExtras>();
  let error: string | null = indexerUrl === null ? "IndexerOff" : null;

  /** One page: its items as the schema shapes them, each with the extras the schema does not name, checked apart. */
  async function page(offset: number) {
    const url = `${indexerUrl}/api/v1/openings?closed=false&limit=${LABELS_PAGE}&offset=${offset}`;
    const answer = await get(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!answer.ok) throw Object.assign(new Error(`status ${answer.status}`), { name: "IndexerStatus" });
    const raw: unknown = await answer.json();
    const parsed = OpeningsSchema.parse(raw);
    return { total: parsed.total, items: pairByKey(parsed.items, raw) };
  }

  return {
    async refresh() {
      if (indexerUrl === null) return;
      try {
        const items: Awaited<ReturnType<typeof page>>["items"] = [];
        for (let n = 0, offset = 0; n < MAX_PAGES; n++) {
          const answer = await page(offset);
          items.push(...answer.items);
          offset += answer.items.length;
          if (answer.items.length === 0 || offset >= answer.total) break;
        }
        const key = ({ item: i }: (typeof items)[number]) => keyOf(i.campaign, i.id, i.opens_at);
        labels = new Map(items.map((i) => [key(i), i.item.creator_is_team]));
        extras = new Map(
          items.flatMap((i) =>
            i.cake === null && i.houseDemo === null
              ? []
              : [[key(i), { cake: i.cake, houseDemo: i.houseDemo }] as const],
          ),
        );
        error = null;
      } catch (caught) {
        // Only the error's name: a message could quote the indexer's address, and health is public.
        error = caught instanceof Error ? caught.name : "Error";
      }
    },
    labelOf: (address, id, opensAt) => labels.get(keyOf(address, id.toString(), opensAt.toString())) ?? null,
    cakeOf: (address, id, opensAt) => extras.get(keyOf(address, id.toString(), opensAt.toString()))?.cake ?? null,
    houseDemoOf: (address, id, opensAt) =>
      extras.get(keyOf(address, id.toString(), opensAt.toString()))?.houseDemo ?? null,
    lastError: () => error,
  };
}
