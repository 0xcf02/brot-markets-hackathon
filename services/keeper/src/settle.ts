/**
 * Purpose: the settlement task (TP §3.5, the keeper's cycle, steps 2 to 5), behind KEEPER_SETTLE (off by default;
 *          on for devnet v5 from day one [FD 2026-11-01, D3]). For each campaign whose review window has ended,
 *          whose contest lapsed, or that is finalized, it plans the next steps from the chain (settle-plan.ts), builds
 *          them with the SDK's builders, and lands them (landing.ts: simulated batches, a failing instruction dropped).
 *          It re-reads the campaign and plans again, up to six rounds a cycle (tally, finalize, the entries with the
 *          creator share, the prize and the sealed fees, the fee, the close), then sweeps the fee vault to the config's
 *          fee recipient. Every step is the program's to accept: a second keeper, or a retry, gets the program's
 *          refusal and nothing moves twice. Since keeper v5 (Sprint 31), each finalized campaign's open sponsor prizes
 *          and, after the campaigns, the expired vouchers (settle-v5.ts), each step off while its builder is absent.
 *          Since Sprint 37 a USDC campaign's round goes through settle-usdc.ts (its token tail, its recipients'
 *          ATAs read first), and the cycle ends with the USDC sweep and the escrow releases (settle-tail.ts).
 * Version: 0.4.0 (Sprint 37: USDC; 0.3.0, Sprint 31: the v5 steps; 0.2.1, Sprint 16: `settle_invariant`)
 * Sprint:  07 carry-over (Sprint 06 DoD); 14 and 15 (lane L14K); 16 (lane L16P); 31 (keeper v5); 37 (lane s37a)
 */
import type { Address } from "@solana/kit";
import { Currency, decodeCampaign, fetchRaw, type SolanaRpc } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildFinalizeCampaign,
  buildSettleCreatorShare,
  buildSettlePrize,
  buildSettleSealedFee,
  buildSweepFees,
  buildTallyLateJoins,
} from "@brot/sdk/tx";

import { listPrizeSponsors } from "./accounts-v5";
import type { Alerter } from "./alert";
import type { Backoff, DailyClock } from "./backoff";
import { withRetry } from "./backoff";
import { listEntries, listSealedFees, type OpenCampaign } from "./campaigns";
import type { ChainView } from "./chain";
import { landItems, reservedOnly, type Item, type ItemResult, type LandingContext } from "./landing";
import { log as journal } from "./log";
import { alertInvariants, type InvariantAlerts } from "./settle-alert";
import {
  inSettlement,
  needsEntries,
  needsSealed,
  pendingOf,
  planCampaign,
  shareReserved,
  stepKey,
  type Pending,
  type Step,
} from "./settle-plan";
import { needsSponsors, sponsorPrizeSteps } from "./settle-plan-v5";
import { settleTail } from "./settle-tail";
import { buildSettleEntryV5, buildV5Step } from "./settle-v5";
import { landUsdc } from "./settle-usdc";
import type { UsdcState } from "./usdc-state";
import type { V5Builders } from "./v5-builders";
import type { VoucherBook } from "./voucher-book";

export type SettleContext = {
  landing: LandingContext;
  /** KEEPER_SETTLE=on. Off: the pending work is reported and nothing is simulated or sent. */
  enabled: boolean;
  backoff: Backoff;
  claims: DailyClock;
  /** The fee vault is swept only once it holds at least this much above its rent. */
  sweepMinLamports: bigint;
  now?: () => number;
  log?: (event: string, fields: Record<string, unknown>) => void;
  /** `settle_invariant` once per campaign (settle-alert.ts); absent: refusals are only logged. */
  invariants?: InvariantAlerts;
  /** Keeper v5's injected builders (v5-builders.ts); a step without one is off. */
  v5?: V5Builders;
  /** Sprint 37: what the keeper remembers of USDC recipients and escrows across cycles (usdc-state.ts). */
  usdc?: UsdcState;
  /** `payout_held` while a USDC payout waits for a missing ATA (RT-2); absent: only the journal line. */
  alerter?: Alerter;
  /** RPC audit: the vouchers listed every ten minutes (voucher-book.ts); absent: listed every cycle. */
  vouchers?: VoucherBook;
};

export type SettleReport = {
  enabled: boolean;
  pending: Pending;
  landed: number;
  wouldSend: number;
  refused: number;
  failed: number;
};

const MAX_ROUNDS = 6;
const isItem = (item: Item | null): item is Item => item !== null;

/** The SDK's instruction for `step`, with the destinations the plan read from the chain; null for a step that is off. */
export async function buildStep(step: Step, v5: V5Builders = {}): Promise<Item | null> {
  const key = stepKey(step);
  switch (step.kind) {
    case "sponsorPrize":
    case "voucherReclaim":
      return buildV5Step(step, v5);
    case "tally":
      return { key, kind: step.kind, ix: await buildTallyLateJoins(step) };
    case "finalize":
      return { key, kind: step.kind, ix: await buildFinalizeCampaign(step) };
    case "settleEntry":
      return buildSettleEntryV5(step, v5);
    case "creatorShare":
      return { key, kind: step.kind, ix: await buildSettleCreatorShare(step) };
    case "collectFee":
      return { key, kind: step.kind, ix: await buildCollectFee(step) };
    case "settlePrize":
      return { key, kind: step.kind, ix: await buildSettlePrize(step) };
    case "sealedFee":
      return { key, kind: step.kind, ix: await buildSettleSealedFee(step) };
    case "close":
      return { key, kind: step.kind, ix: await buildCloseCampaign(step) };
    case "sweep":
      return { key, kind: step.kind, ix: await buildSweepFees(step) };
  }
}

/** The campaign as it stands now, or `null` once it is closed. */
async function reread(rpc: SolanaRpc, at: Address): Promise<OpenCampaign | null> {
  const raw = await withRetry(() => fetchRaw(rpc, at));
  return raw ? { address: at, campaign: decodeCampaign(raw) } : null;
}

export function record(ctx: SettleContext, report: SettleReport, results: readonly ItemResult[]): void {
  const now = (ctx.now ?? Date.now)();
  for (const result of results) {
    report[result.outcome]++;
    if (result.outcome === "landed" || result.outcome === "wouldSend") ctx.backoff.succeeded(result.key);
    else ctx.backoff.failed(result.key, now);
    (ctx.log ?? journal)(`settle-${result.outcome}`, {
      step: result.key,
      detail: result.detail,
      signature: result.signature ?? null,
    });
  }
}

async function settleOne(ctx: SettleContext, first: OpenCampaign, chainNow: bigint, report: SettleReport) {
  const wall = ctx.now ?? Date.now;
  const rpc = ctx.landing.rpc;
  let at: OpenCampaign | null = first;
  for (let round = 0; round < MAX_ROUNDS && at; round++) {
    const current: OpenCampaign = at;
    const entries = needsEntries(current.campaign, chainNow)
      ? await withRetry(() => listEntries(rpc, current.address))
      : null;
    const sealed = needsSealed(current.campaign) ? await withRetry(() => listSealedFees(rpc, current.address)) : null;
    const prizes =
      needsSponsors(current.campaign) && ctx.v5?.settleSponsorPrize
        ? await withRetry(() => listPrizeSponsors(rpc, current.address))
        : null;
    const claimKey = `claim:${current.address}`;
    // The daily clock starts only once a reserve is seen (its first sighting waits a day, backoff.ts).
    const claimDue = shareReserved(current.campaign) && ctx.claims.due(claimKey, wall());
    const steps = [
      ...planCampaign(current, entries, chainNow, claimDue, sealed),
      ...sponsorPrizeSteps(current, prizes),
    ];
    const eligible = steps.filter((step) => ctx.backoff.ready(stepKey(step), wall()));
    if (eligible.length === 0) return;
    if (eligible.some((step) => step.kind === "creatorShare" && step.claim)) ctx.claims.mark(claimKey, wall());
    // Sprint 37: a USDC campaign takes its token tail, its recipients' ATAs read first (settle-usdc.ts).
    const results =
      current.campaign.currency === Currency.Usdc
        ? await landUsdc(ctx, current, eligible)
        : await landItems(ctx.landing, (await Promise.all(eligible.map((s) => buildStep(s, ctx.v5)))).filter(isItem));
    record(ctx, report, results);
    alertInvariants(ctx.invariants, current.address, results);
    // A landed reserve (`PayoutReserved` only) moved nothing: no progress, no new round (Sprint 37's fix round).
    if (!results.some((result) => result.outcome === "landed" && !reservedOnly(result))) return;
    at = await reread(rpc, current.address);
  }
}

/** The settlement work of one cycle; with the switch off, only the pending counts. */
export async function settleTask(ctx: SettleContext, view: ChainView): Promise<SettleReport> {
  const now = view.chain.unixTimestamp;
  const report: SettleReport = {
    enabled: ctx.enabled,
    pending: pendingOf(view.campaigns, now),
    landed: 0,
    wouldSend: 0,
    refused: 0,
    failed: 0,
  };
  if (!ctx.enabled) return report;
  for (const at of view.campaigns) {
    if (!inSettlement(at.campaign, now)) continue;
    try {
      await settleOne(ctx, at, now, report);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      (ctx.log ?? journal)("settle-error", { campaign: at.address, detail });
    }
  }
  await settleTail(ctx, view, report);
  return report;
}
