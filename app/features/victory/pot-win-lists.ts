/**
 * Purpose: the pot a settled entry belongs to, found in the lists everyone reads (Sprint 51's fix round, privacy M1): the open pots'
 *          list and the closed pots' newest pages (`GET /pots?closed=&limit=&offset=`, the same answer for every visitor), never
 *          the route of one pot. Brot's access log therefore holds the same few list paths for every wallet, not one path per
 *          pot this wallet settled in. Each entry goes to ITS OWN opening (an address can be asked again): the opening that closed
 *          first at or after the entry's slot, else the opening on chain when the entry landed after its entries closed
 *          (../pot/own-pots.ts, one rule for My entries and the notification); with neither, `null` (the look is not whole and
 *          is tried again). Pages are read lazily, at most the bounds of My entries' own reads, and once per look.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import type { PotSummary } from "@brot/sdk/schemas";

import { belongsToLive, closedOpeningOf } from "@/features/pot/own-pots";
import { CLOSED_PAGES_MAX, LIST_PAGE, OPEN_PAGES_MAX, type PotListApi } from "@/features/pot/own-reads";
import type { PotLookup } from "./pot-wins";

/**
 * A lookup over the shared lists, whose pages it keeps for the look. `gone` says the look was let go of: no page is asked after it
 * (Sprint 53, differential L6; at most the 3 + 5 pages a look walks, none after the wallet left).
 */
export function sharedPotLookup(api: PotListApi, gone: () => boolean = () => false): PotLookup {
  const pages = new Map<string, Promise<PotSummary[]>>();
  const page = (closed: boolean, n: number) => {
    const key = `${closed}:${n}`;
    if (!pages.has(key)) pages.set(key, api.listPots({ closed, limit: LIST_PAGE, offset: n * LIST_PAGE }));
    return pages.get(key)!;
  };
  /** The pot's summary in the open list (every page until found or the bound). */
  const live = async (pot: string): Promise<PotSummary | null> => {
    for (let n = 0; n < OPEN_PAGES_MAX; n++) {
      if (gone()) return null;
      const items = await page(false, n);
      const hit = items.find((s) => s.pot === pot);
      if (hit) return hit;
      if (items.length < LIST_PAGE) break;
    }
    return null;
  };
  /** The closed opening of `pot` that closed first at or after `slot`: pages newest first, until one older than the slot. */
  const closed = async (pot: string, slot: bigint): Promise<PotSummary | null> => {
    const seen: PotSummary[] = [];
    for (let n = 0; n < CLOSED_PAGES_MAX; n++) {
      if (gone()) return null;
      const items = await page(true, n);
      seen.push(...items);
      const oldest = items.at(-1);
      const olderThanEntry =
        oldest?.closed_slot !== null && oldest?.closed_slot !== undefined && BigInt(oldest.closed_slot) < slot;
      if (items.length < LIST_PAGE || olderThanEntry) break;
    }
    return closedOpeningOf(pot, slot, seen) ?? null;
  };
  return async (entry) => {
    const open = await live(entry.pot);
    if (open && belongsToLive({ blockTime: entry.blockTime }, open)) return open;
    return closed(entry.pot, entry.slot);
  };
}
