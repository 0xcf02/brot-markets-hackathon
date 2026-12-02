/**
 * Purpose: the end of the settlement task's cycle (moved out of settle.ts in Sprint 31): since keeper v5, the expired
 *          vouchers back to their stored loaders (settle-v5.ts, only while the reclaim's builder is present); then, as
 *          since Sprint 06, the sweep of the fee vault to the config's fee recipient once it holds at least the minimum
 *          above its rent. Since Sprint 37 (lane s37a): a USDC voucher's reclaim with its token tail
 *          (reclaim-usdc.ts), the USDC sweep of the config's mint (sweep-usdc.ts) and the escrow releases
 *          (usdc-escrows.ts), each only where USDC is in use. Each failure is logged and stops nothing else.
 *          Since the RPC audit (2026-11-18): the vouchers come from the book (voucher-book.ts, listed every ten
 *          minutes), the fee vault's balance from the cycle's head batch unless this keeper sent something since
 *          (chain.ts's `readAgain`), and the rent minimum is asked once per process.
 * Version: 0.3.0 (RPC audit: the voucher book, the head batch's balance, `rentOnce`; 0.2.0, Sprint 37: USDC)
 * Sprint:  07 carry-over (Sprint 06 DoD); 31 (keeper v5); 37 (lane s37a); RPC audit, 2026-11-18
 */
import type { Address } from "@solana/kit";
import { feeVaultAddress, rentOnce } from "@brot/sdk/read";

import { withRetry } from "./backoff";
import { readAgain, type ChainView } from "./chain";
import { landItems } from "./landing";
import { log as journal } from "./log";
import { buildStep, record, type SettleContext, type SettleReport } from "./settle";
import { planSweep, stepKey } from "./settle-plan";
import { onLane } from "./day-wire";
import { tailOf } from "./settle-lane";
import { reclaimItems } from "./settle-v5";
import { releaseEscrows } from "./usdc-escrows";
import { reclaimUsdc } from "./reclaim-usdc";
import { sweepUsdc } from "./sweep-usdc";
import { vouchersDue } from "./voucher-book";

const failed = (ctx: SettleContext, step: string, error: unknown) =>
  (ctx.log ?? journal)("settle-error", { step, detail: error instanceof Error ? error.message : error });

/** The expired vouchers back to their loaders, only while the reclaim's builder is present; USDC ones with their tail. */
export async function reclaim(ctx: SettleContext, view: ChainView, report: SettleReport): Promise<void> {
  if (!ctx.v5?.voucherReclaim) return; // the vouchers are not even listed while the step is off
  const now = view.chain.unixTimestamp;
  try {
    const wall = (ctx.now ?? Date.now)();
    const ready = (key: string) => ctx.backoff.ready(key, wall);
    const vouchers = await vouchersDue(ctx.landing.rpc, ctx.vouchers, view, wall, ready);
    const items = (await reclaimItems(vouchers, ctx.v5, now)).filter((i) => ready(i.key));
    if (items.length > 0) record(ctx, report, await landItems(onLane(ctx.landing, "P"), items)); // Sprint 54: the listing is the floor's, the send a payout's
    record(ctx, report, await reclaimUsdc(tailOf(ctx, "P"), vouchers, view.config, now));
  } catch (error) {
    failed(ctx, "voucherReclaim", error);
  }
}

export async function sweep(ctx: SettleContext, view: ChainView, feeRecipient: Address, report: SettleReport) {
  const rpc = ctx.landing.rpc;
  try {
    const vault = await feeVaultAddress();
    const { accounts } = await withRetry(() => readAgain(rpc, view, [vault]));
    const lamports = accounts.get(vault)?.lamports ?? 0n; // a fee vault that does not exist holds nothing
    // Sprint 54: the sweep's reads are the floor's (lane F; the rent minimum is asked once per CLIENT, `rentOnce`, so it must be the F client's), its send a payout's.
    const step = planSweep(lamports, await rentOnce(rpc, 0), ctx.sweepMinLamports, feeRecipient);
    if (!step || !ctx.backoff.ready(stepKey(step), (ctx.now ?? Date.now)())) return;
    record(ctx, report, await landItems(onLane(ctx.landing, "P"), [(await buildStep(step))!]));
  } catch (error) {
    failed(ctx, "sweep", error);
  }
}

/** After the campaigns: the reclaims, the SOL sweep, then, where USDC is in use, its sweep and the escrow releases. */
export async function settleTail(ctx: SettleContext, view: ChainView, report: SettleReport): Promise<void> {
  await reclaim(ctx, view, report); // Sprint 54: reads on the floor's client (lane F), sends and the USDC tail on the payouts' (lane P)
  if (!view.config) return;
  await sweep(ctx, view, view.config.feeRecipient, report);
  try {
    record(ctx, report, await sweepUsdc(ctx, view.config, view));
  } catch (error) {
    failed(ctx, "sweepToken", error);
  }
  try {
    if (ctx.usdc) record(ctx, report, await releaseEscrows(tailOf(ctx, "Q"), ctx.usdc, view)); // the releases are a queue item (lane Q)
  } catch (error) {
    failed(ctx, "escrowRelease", error);
  }
}
