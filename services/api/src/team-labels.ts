/**
 * Purpose: the team label of each live campaign, as the indexer decided it at the campaign's `CampaignOpened` against
 *          the team in use then (Sprint 31, carried from Sprint 23's review: services/indexer/src/team-at.ts), read from
 *          the indexer's openings route (`/api/v1/openings?closed=false`, paged, each page checked by its schema in
 *          @brot/sdk/schemas) on the indexer's loopback address, after each snapshot. A later team change never
 *          relabels an earlier campaign: the config's current team is never read for it. An opening is matched by its
 *          address, id and opening time, so a closed campaign's address carrying a new one is never labelled with the
 *          old one's word; one the indexer has not read yet has no label (null), and the API then labels from its
 *          origin alone (dto.ts). A failed read keeps the last good labels and names the error, never the URL.
 * Version: 0.0.1
 * Sprint:  31 (the API DTOs)
 */
import { OpeningsSchema, type OpeningLabel } from "@brot/sdk/schemas";

export type TeamLabels = {
  refresh(): Promise<void>;
  /** The indexer's `creator_is_team` for that opening, or null when it has none. */
  labelOf(address: string, id: bigint, opensAt: bigint): boolean | null;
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
  let error: string | null = indexerUrl === null ? "IndexerOff" : null;

  async function page(offset: number) {
    const url = `${indexerUrl}/api/v1/openings?closed=false&limit=${LABELS_PAGE}&offset=${offset}`;
    const answer = await get(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!answer.ok) throw Object.assign(new Error(`status ${answer.status}`), { name: "IndexerStatus" });
    return OpeningsSchema.parse(await answer.json());
  }

  return {
    async refresh() {
      if (indexerUrl === null) return;
      try {
        const items: OpeningLabel[] = [];
        for (let n = 0, offset = 0; n < MAX_PAGES; n++) {
          const answer = await page(offset);
          items.push(...answer.items);
          offset += answer.items.length;
          if (answer.items.length === 0 || offset >= answer.total) break;
        }
        labels = new Map(items.map((i) => [keyOf(i.campaign, i.id, i.opens_at), i.creator_is_team]));
        error = null;
      } catch (caught) {
        // Only the error's name: a message could quote the indexer's address, and health is public.
        error = caught instanceof Error ? caught.name : "Error";
      }
    },
    labelOf: (address, id, opensAt) => labels.get(keyOf(address, id.toString(), opensAt.toString())) ?? null,
    lastError: () => error,
  };
}
