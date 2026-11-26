/**
 * Purpose: the Cake duties' hourly scan (Sprint 47, lane qs; QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.1 and 7.8),
 *          run by cake-runner.ts after the duties: every Cake of the program listed once, at most `RELEASE_PER_SCAN`
 *          of those nobody holds released, oldest first [ORCH 2026-11-24, decision 22]; the price accounts the keeper
 *          posted reclaimed once no Cake of an open, reviewed or contested kind 19 campaign needs them, and none at all
 *          in an hour when a Cake does not decode (it fails closed); the encoded VAAs the keeper still owns closed
 *          (a close that failed earlier). It runs only while a kind 19 campaign or a pot is in view, or once after a start when
 *          the config's kind 19 bit is on, so an idle devnet costs nothing more; a failed scan backs off.
 * Version: 0.2.1 (Sprint 50's fix round: a pot's Cake needs its proofs while the pot is open, in review or contested;
 *          0.2.0, the fix round: the gate, the cap, the VAA sweep, failing closed, the back-off; 0.1.0, the first pass)
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import { Status } from "@brot/sdk/read";

import type { CakeMemory } from "./cake-memory";
import { listCakes, releaseCakes } from "./cake-release";
import { CAKE_KIND } from "./cake-rules";
import type { ChainView } from "./chain";
import type { LandingContext } from "./landing";
import { closeStrandedVaas, listPosted, needsOf, reclaim, reclaimable } from "./price-accounts";

/** Releases a scan sends at most [ORCH 2026-11-24, decision 22: "a few an hour"; the number: 3]. */
export const RELEASE_PER_SCAN = 3;

export type ScanReport = { cakes: number; released: number; posted: number; reclaimed: number; vaas: number } | null;

/** The statuses in which a campaign's Cake may still need its proofs (stage 1 re-proves them). */
const NEEDS_PROOFS = new Set([Status.Open, Status.InReview, Status.Contested]);
const KIND_19_BIT = 2 ** CAKE_KIND;

/**
 * Whether the scan is worth its two reads: kind 19 or a pot in view (a pot's price accounts are reclaimed here too), or the
 * first scan after a start with bit 19 on.
 */
export function scanWanted(view: ChainView, scannedOnce: boolean): boolean {
  if (view.campaigns.some((c) => c.campaign.kind === CAKE_KIND) || (view.pots ?? []).length > 0) return true;
  const kinds = (view.config as { switches?: { kindsEnabled?: number } } | null)?.switches?.kindsEnabled ?? 0;
  return !scannedOnce && Math.floor(kinds / KIND_19_BIT) % 2 === 1;
}

export async function cakeScan(
  memory: CakeMemory,
  landing: LandingContext,
  view: ChainView,
  nowMs: number,
  log: (event: string, fields: Record<string, unknown>) => void,
): Promise<ScanReport> {
  if (!memory.mayScan(nowMs) || !scanWanted(view, memory.scannedOnce)) return null;
  try {
    const { cakes, undecodable } = await listCakes(landing.rpc);
    const released = await releaseCakes(landing, cakes, view.campaigns, view.chain.slot, RELEASE_PER_SCAN);
    for (const r of released.refused) log("cake-release-refused", r);
    // A pot's Cake names the pot as its owner: its price accounts are kept while the pot may still re-read them (RT-7).
    const live = new Map<string, Status>([
      ...view.campaigns.map((c): [string, Status] => [String(c.address), c.campaign.status]),
      ...(view.pots ?? []).map((p): [string, Status] => [String(p.address), p.pot.status]),
    ]);
    const needed = cakes
      .filter((c) => NEEDS_PROOFS.has(live.get(c.cake.owner) ?? Status.Settled))
      .flatMap((c) => needsOf(c.cake));
    const posted = await listPosted(landing.rpc, landing.payer.address);
    // A Cake that does not decode may need any proof: no reclaim this hour (red team L7).
    const stale = undecodable > 0 ? [] : reclaimable(posted, needed, view.chain.slot);
    if (undecodable > 0) log("price-reclaim-held", { undecodable });
    const reclaimed = await reclaim({ landing }, stale);
    if (reclaimed && reclaimed.ok === false) log("price-reclaim", { detail: reclaimed.detail });
    const vaas = await closeStrandedVaas(landing);
    memory.scanned(nowMs, true);
    return {
      cakes: cakes.length,
      released: released.released.length,
      posted: posted.length,
      reclaimed: reclaimed?.ok === true ? stale.length : 0,
      vaas,
    };
  } catch (error) {
    memory.scanned(nowMs, false);
    log("cake-scan", { detail: error instanceof Error ? error.message : String(error) });
    return null;
  }
}
