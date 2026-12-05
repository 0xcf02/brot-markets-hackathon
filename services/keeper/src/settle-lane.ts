/**
 * Purpose: the lane of a settlement round (Sprint 54, lane qs, the keeper's day, stage 1; design v2 R1 and the table of section 2): a campaign that is
 *          not yet finalized is in its tally and its finalization, duties with a date (lane D, with their listing and re-read); a finalized one is in
 *          its payouts (lane P, never held). A round's plan holds one or the other, never both, so no transaction mixes the two. The tail's USDC
 *          escrow releases are a queue item (lane Q). A context without lanes is returned unchanged: no sender behaves differently.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { decodeCampaign, fetchRaw, type Campaign, type SolanaRpc } from "@brot/sdk/read";
import type { Address } from "@solana/kit";

import { withRetry } from "./backoff";
import type { OpenCampaign } from "./campaigns";
import { onLane } from "./day-wire";
import type { SettleContext } from "./settle";
import { finalized } from "./settle-plan";

/** `ctx` with the landing of the lane `campaign`'s next round rides. */
export const roundOf = (ctx: SettleContext, campaign: Campaign): SettleContext => ({
  ...ctx,
  landing: onLane(ctx.landing, finalized(campaign) ? "P" : "D"),
});

/** `ctx` with the landing of lane `lane` (the tail's: P for the sweeps and reclaims, Q for the escrow releases). */
export const tailOf = (ctx: SettleContext, lane: "P" | "Q"): SettleContext => ({ ...ctx, landing: onLane(ctx.landing, lane) });

/** The campaign as it stands now, or `null` once it is closed (moved here from settle.ts, unchanged, to keep that file under 200 lines). */
export async function reread(rpc: SolanaRpc, at: Address): Promise<OpenCampaign | null> {
  const raw = await withRetry(() => fetchRaw(rpc, at));
  return raw ? { address: at, campaign: decodeCampaign(raw) } : null;
}
