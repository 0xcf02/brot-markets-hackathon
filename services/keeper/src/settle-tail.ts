/**
 * Purpose: the end of the settlement task's cycle (moved out of settle.ts in Sprint 31): since keeper v5, the expired
 *          vouchers back to their stored loaders (settle-v5.ts, only while the reclaim's builder is present); then, as
 *          since Sprint 06, the sweep of the fee vault to the config's fee recipient once it holds at least the minimum
 *          above its rent. Since Sprint 37 (lane s37a): a USDC voucher's reclaim with its token tail
 *          (reclaim-usdc.ts), the USDC sweep of the config's mint (sweep-usdc.ts) and the escrow releases
 *          (usdc-escrows.ts), each only where USDC is in use. Each failure is logged and stops nothing else.
 * Version: 0.2.0 (Sprint 37: USDC; 0.1.0, Sprint 31: the voucher reclaims; the sweep moved here)
 * Sprint:  07 carry-over (Sprint 06 DoD); 31 (keeper v5); 37 (lane s37a)
 */
import { address, type Address } from "@solana/kit";
import { feeVaultAddress, rentExemptMinimum } from "@brot/sdk/read";

import { listVouchers } from "./accounts-v5";
import { withRetry } from "./backoff";
import type { ChainView } from "./chain";
import { landItems } from "./landing";
import { log as journal } from "./log";
import { buildStep, record, type SettleContext, type SettleReport } from "./settle";
import { planSweep, stepKey } from "./settle-plan";
import { reclaimItems } from "./settle-v5";
import { releaseEscrows } from "./usdc-escrows";
import { reclaimUsdc } from "./reclaim-usdc";
import { sweepUsdc } from "./sweep-usdc";

const failed = (ctx: SettleContext, step: string, error: unknown) =>
  (ctx.log ?? journal)("settle-error", { step, detail: error instanceof Error ? error.message : error });

/** The expired vouchers back to their loaders, only while the reclaim's builder is present; USDC ones with their tail. */
export async function reclaim(ctx: SettleContext, view: ChainView, report: SettleReport): Promise<void> {
  if (!ctx.v5?.voucherReclaim) return; // the vouchers are not even listed while the step is off
  const now = view.chain.unixTimestamp;
  try {
    const wall = (ctx.now ?? Date.now)();
    const vouchers = await listVouchers(ctx.landing.rpc);
    const items = (await reclaimItems(vouchers, ctx.v5, now)).filter((i) => ctx.backoff.ready(i.key, wall));
    if (items.length > 0) record(ctx, report, await landItems(ctx.landing, items));
    record(ctx, report, await reclaimUsdc(ctx, vouchers, view.config, now));
  } catch (error) {
    failed(ctx, "voucherReclaim", error);
  }
}

export async function sweep(ctx: SettleContext, feeRecipient: Address, report: SettleReport): Promise<void> {
  const rpc = ctx.landing.rpc;
  try {
    const vault = await feeVaultAddress();
    const { value } = await withRetry(() => rpc.getBalance(address(vault)).send());
    const step = planSweep(BigInt(value), await rentExemptMinimum(rpc, 0), ctx.sweepMinLamports, feeRecipient);
    if (!step || !ctx.backoff.ready(stepKey(step), (ctx.now ?? Date.now)())) return;
    record(ctx, report, await landItems(ctx.landing, [(await buildStep(step))!]));
  } catch (error) {
    failed(ctx, "sweep", error);
  }
}

/** After the campaigns: the reclaims, the SOL sweep, then, where USDC is in use, its sweep and the escrow releases. */
export async function settleTail(ctx: SettleContext, view: ChainView, report: SettleReport): Promise<void> {
  await reclaim(ctx, view, report);
  if (!view.config) return;
  await sweep(ctx, view.config.feeRecipient, report);
  try {
    record(ctx, report, await sweepUsdc(ctx, view.config));
  } catch (error) {
    failed(ctx, "sweepToken", error);
  }
  try {
    if (ctx.usdc) record(ctx, report, await releaseEscrows(ctx, ctx.usdc));
  } catch (error) {
    failed(ctx, "escrowRelease", error);
  }
}
