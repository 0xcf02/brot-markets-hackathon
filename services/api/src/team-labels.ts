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
 *          names a kind 19 campaign's answers (cake-names.ts checks it), matched the same way and kept or dropped with
 *          the labels; `null` for an opening without one.
 * Version: 0.1.0 (Sprint 49: `cakeOf`; 0.0.1)
 * Sprint:  31 (the API DTOs); 49 (lane qs)
 */
import { OpeningsSchema } from "@brot/sdk/schemas";

import { parseCakeNames, type CakeNames } from "./cake-names";

export type TeamLabels = {
  refresh(): Promise<void>;
  /** The indexer's `creator_is_team` for that opening, or null when it has none. */
  labelOf(address: string, id: bigint, opensAt: bigint): boolean | null;
  /** The indexer's `cake` for that opening (kind 19's names), or null when it has none. */
  cakeOf(address: string, id: bigint, opensAt: bigint): CakeNames | null;
  lastError(): string | null;
};

export const LABELS_PAGE = 1_000;
/** At most this many pages a refresh (a million live openings): a runaway answer cannot hold the loop. */
const MAX_PAGES = 1_000;

const keyOf = (address: string, id: string, opensAt: string) => `${address}:${id}:${opensAt}`;

export function createTeamLabels(
  indexerUrl: string | null,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): TeamLabels {
  const get = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 2_500;
  let labels = new Map<string, boolean>();
  let cakes = new Map<string, CakeNames>();
  let error: string | null = indexerUrl === null ? "IndexerOff" : null;

  /** One page: its items as the schema shapes them, each with the `cake` the schema does not name, checked apart. */
  async function page(offset: number) {
    const url = `${indexerUrl}/api/v1/openings?closed=false&limit=${LABELS_PAGE}&offset=${offset}`;
    const answer = await get(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!answer.ok) throw Object.assign(new Error(`status ${answer.status}`), { name: "IndexerStatus" });
    const raw = (await answer.json()) as { items?: readonly { cake?: unknown }[] };
    const parsed = OpeningsSchema.parse(raw);
    const items = parsed.items.map((item, i) => ({ item, cake: parseCakeNames(raw.items?.[i]?.cake) }));
    return { total: parsed.total, items };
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
        cakes = new Map(items.flatMap((i) => (i.cake === null ? [] : [[key(i), i.cake] as const])));
        error = null;
      } catch (caught) {
        // Only the error's name: a message could quote the indexer's address, and health is public.
        error = caught instanceof Error ? caught.name : "Error";
      }
    },
    labelOf: (address, id, opensAt) => labels.get(keyOf(address, id.toString(), opensAt.toString())) ?? null,
    cakeOf: (address, id, opensAt) => cakes.get(keyOf(address, id.toString(), opensAt.toString())) ?? null,
    lastError: () => error,
  };
}
