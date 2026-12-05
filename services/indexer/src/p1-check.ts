/**
 * Purpose: P-1's byte cross-checked against the chain (Sprint 46, lane qs, the fix round; red team L1, coordinator L-3,
 *          diff audit L-4): for every campaign whose account still exists, the live read of each refresh (live.ts)
 *          already holds its byte 765; when the byte the indexer rebuilt from the events (void-class.ts) differs, the
 *          void class the admin panel and the KPIs show for it would be wrong, so the indexer alerts
 *          (`void_class_mismatch`) and names both. Kinds that read no Pyth feed hold 0 on both sides. No RPC call.
 *          Since Sprint 47, kind 19 too: every one holds 1, so a live one at 0 is named.
 * Version: 0.2.0 (Sprint 47: kind 19; 0.1.0, Sprint 46)
 * Sprint:  46 (the question expansion's services, lane qs); 47 (lane qs)
 */
import { ReaderKind, readsFeed, type Campaign } from "@brot/sdk/read";

import type { Store } from "./db/store";
import { priceFailureByte, switchTimeline } from "./void-class";

export type P1Mismatch = { address: string; opening: number; live: number; rebuilt: number };

/** Every live campaign (kinds 0, 8 and 19) whose byte 765 differs from the rebuilt one. */
export function p1Mismatches(store: Store, live: ReadonlyMap<string, Campaign>): P1Mismatch[] {
  const timeline = switchTimeline(store);
  const latest = store.db.prepare("SELECT max(opening) AS opening FROM campaigns WHERE address = ?");
  const out: P1Mismatch[] = [];
  for (const [address, campaign] of live) {
    if (!readsFeed(campaign.kind) && campaign.kind !== ReaderKind.CakeAnswer) continue;
    const opening = (latest.get(address) as { opening: number | null } | null)?.opening ?? null;
    if (opening === null) continue;
    const rebuilt = priceFailureByte(store, timeline, address, opening);
    const byte = campaign.reserved[0] ?? 0;
    if (byte !== rebuilt) out.push({ address, opening, live: byte, rebuilt });
  }
  return out;
}
