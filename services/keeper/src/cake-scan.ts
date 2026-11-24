/**
 * Purpose: the Cake duties' hourly scan (Sprint 47, lane qs; QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.1 and 7.8):
 *          every Cake of the program listed once, the ones nobody holds released (cake-release.ts); and the price
 *          accounts the keeper posted listed once, the ones no Cake of an open, reviewed or contested kind 19 campaign
 *          still needs reclaimed (price-accounts.ts). Two `getProgramAccounts` an hour, and none while the cycle sees
 *          no kind 19 campaign and the last scan found neither a Cake nor a posted account [PROP].
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import { Status } from "@brot/sdk/read";

import type { CakeMemory } from "./cake-memory";
import { listCakes, releaseCakes } from "./cake-release";
import { CAKE_KIND } from "./cake-rules";
import type { ChainView } from "./chain";
import type { LandingContext } from "./landing";
import { listPosted, needsOf, reclaim, reclaimable } from "./price-accounts";

export const SCAN_EVERY_MS = 3_600_000;

export type ScanReport = { cakes: number; released: number; posted: number; reclaimed: number } | null;

/** The statuses in which a campaign's Cake may still need its proofs (stage 1 re-proves them). */
const NEEDS_PROOFS = new Set([Status.Open, Status.InReview, Status.Contested]);

export async function cakeScan(
  memory: CakeMemory & { scanFound?: number },
  landing: LandingContext,
  view: ChainView,
  nowMs: number,
  log: (event: string, fields: Record<string, unknown>) => void,
): Promise<ScanReport> {
  if (nowMs - memory.lastScanMs < SCAN_EVERY_MS) return null;
  const any = view.campaigns.some((c) => c.campaign.kind === CAKE_KIND);
  if (!any && (memory.scanFound ?? 1) === 0) return null;
  memory.lastScanMs = nowMs;
  const cakes = await listCakes(landing.rpc);
  const released = await releaseCakes(landing, cakes, view.campaigns, view.chain.slot);
  for (const r of released.refused) log("cake-release-refused", r);
  const live = new Map(view.campaigns.map((c) => [String(c.address), c.campaign.status]));
  const needed = cakes
    .filter((c) => NEEDS_PROOFS.has(live.get(c.cake.owner) ?? Status.Settled))
    .flatMap((c) => needsOf(c.cake));
  const posted = await listPosted(landing.rpc, landing.payer.address);
  const stale = reclaimable(posted, needed, view.chain.slot);
  const reclaimed = await reclaim({ landing }, stale);
  if (reclaimed && reclaimed.ok === false) log("price-reclaim", { detail: reclaimed.detail });
  memory.scanFound = cakes.length + posted.length;
  return {
    cakes: cakes.length,
    released: released.released.length,
    posted: posted.length,
    reclaimed: reclaimed?.ok === true ? stale.length : 0,
  };
}
