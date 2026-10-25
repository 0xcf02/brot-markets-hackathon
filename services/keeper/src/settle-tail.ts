/**
 * Purpose: the end of the settlement task's cycle (moved out of settle.ts in Sprint 31): since keeper v5, the expired
 *          vouchers back to their stored loaders (settle-v5.ts, only while the reclaim's builder is present); then, as
 *          since Sprint 06, the sweep of the fee vault to the config's fee recipient once it holds at least the minimum
 *          above its rent. Each failure is logged and stops nothing else.
 * Version: 0.1.0 (Sprint 31: the voucher reclaims; the sweep moved here)
 * Sprint:  07 carry-over (Sprint 06 DoD); 31 (keeper v5)
 */
import { address, type Address } from "@solana/kit";
import { feeVaultAddress, rentExemptMinimum } from "@brot/sdk/read";

import { withRetry } from "./backoff";
import { landItems } from "./landing";
import { log as journal } from "./log";
import { buildStep, record, type SettleContext, type SettleReport } from "./settle";
import { planSweep, stepKey } from "./settle-plan";
import { reclaimItems } from "./settle-v5";

const failed = (ctx: SettleContext, step: string, error: unknown) =>
  (ctx.log ?? journal)("settle-error", { step, detail: error instanceof Error ? error.message : error });

/** The expired vouchers back to their loaders, only while the reclaim's builder is present. */
export async function reclaim(ctx: SettleContext, now: bigint, report: SettleReport): Promise<void> {
  try {
    const wall = (ctx.now ?? Date.now)();
    const items = (await reclaimItems(ctx.landing.rpc, ctx.v5 ?? {}, now)).filter((i) =>
      ctx.backoff.ready(i.key, wall),
    );
    if (items.length > 0) record(ctx, report, await landItems(ctx.landing, items));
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
