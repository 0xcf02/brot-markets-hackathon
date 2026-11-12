/**
 * Purpose: the keeper's part of the pool-price kind (Sprint 43 section 5): while a campaign's window runs (from the
 *          gap cap's lead before entries close until a swap lands after the deadline), `track_pool_window` every
 *          `trackEverySecs` (10 minutes by default, well under the shortest ring the plan measured); at resolution the
 *          track first and then `resolve_campaign` with the window in the proof slot, in one transaction; and, once
 *          the campaign is settled or closed, `close_pool_window` with its rent back to whoever paid it.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind)
 *
 * Every address comes from the chain: the pool is the campaign's metric account, its record the one the pool names,
 * the window the PDA of the campaign, the close's payer the one the window stores. The heartbeat's dust swap is
 * pool-swap.ts's; it is wired by the cycle only when the keeper holds both of a pool's tokens.
 */
import type { Address, Instruction } from "@solana/kit";
import {
  ReaderKind,
  Status,
  decodePoolWindow,
  fetchRaw,
  poolWindowAddress,
  readCpmmPool,
  type Campaign,
} from "@brot/sdk/read";
import { buildClosePoolWindow, buildResolveCampaign, buildTrackPoolWindow } from "@brot/sdk/tx";

import type { OpenCampaign } from "./campaigns";
import { landItems, type Item, type ItemResult, type LandingContext } from "./landing";

export type PoolMemory = { lastTrack: Map<string, bigint> };
export const newPoolMemory = (): PoolMemory => ({ lastTrack: new Map() });

export const isPool = (campaign: Campaign) => campaign.kind === ReaderKind.PoolPriceAverage;

/** The pool's record, as the pool names it (`observation_key`). */
async function recordOf(ctx: LandingContext, pool: Address): Promise<Address> {
  const raw = await fetchRaw(ctx.rpc, pool);
  if (!raw) throw new Error(`the pool ${pool} is gone`);
  return readCpmmPool(raw.owner, raw.data).record;
}

async function trackIx(ctx: LandingContext, open: OpenCampaign): Promise<Instruction> {
  const pool = open.campaign.metricAccount;
  return buildTrackPoolWindow({ payer: ctx.payer, campaign: open.address, pool, record: await recordOf(ctx, pool) });
}

/** At resolution: the track, then the resolution reading the window. */
export async function poolResolveIxs(ctx: LandingContext, open: OpenCampaign): Promise<Instruction[]> {
  const proofAccount = await poolWindowAddress(open.address);
  const resolve = buildResolveCampaign({
    campaign: open.address,
    metricAccount: open.campaign.metricAccount,
    proofAccount,
  });
  return [await trackIx(ctx, open), resolve];
}

/** Whether `open`'s window runs at `now`: from `lead` seconds before entries close, until the deadline has passed. */
export const windowRuns = (c: Campaign, now: bigint, lead: bigint) =>
  c.status === Status.Open && now >= c.entriesCloseAt - lead && now <= c.deadlineAt;

/** One pass: the windows due a track; the windows of settled campaigns closed. */
export async function poolTask(
  ctx: LandingContext,
  campaigns: readonly OpenCampaign[],
  now: bigint,
  memory: PoolMemory,
  o: { lead: bigint; trackEverySecs: bigint },
): Promise<ItemResult[]> {
  const items: Item[] = [];
  for (const open of campaigns.filter((item) => isPool(item.campaign))) {
    const key = open.address as string;
    if (windowRuns(open.campaign, now, o.lead) && now - (memory.lastTrack.get(key) ?? 0n) >= o.trackEverySecs) {
      items.push({ key: `track:${key}`, kind: "resolve", ix: await trackIx(ctx, open) });
      memory.lastTrack.set(key, now);
    }
    if (open.campaign.status === Status.Settled) {
      const window = await poolWindowAddress(open.address);
      const raw = await fetchRaw(ctx.rpc, window);
      if (raw) {
        const payer = decodePoolWindow(raw).payer;
        items.push({
          key: `close-window:${key}`,
          kind: "resolve",
          ix: await buildClosePoolWindow({ campaign: open.address, payer }),
        });
      }
    }
  }
  return items.length === 0 ? [] : landItems(ctx, items);
}
