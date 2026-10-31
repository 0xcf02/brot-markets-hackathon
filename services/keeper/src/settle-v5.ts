/**
 * Purpose: keeper v5's new settlement steps, built and landed (Sprint 31): each v5 step (settle-plan-v5.ts) built by its
 *          injected builder (v5-builders.ts), or left off (null) while the builder is absent, since its instruction is
 *          still a stub; `settle_entry` built by its fee-vault builder once one is injected, by the SDK's current one
 *          until then; and the voucher reclaims of one cycle, after the campaigns: every voucher listed, those past their
 *          expiry planned and landed through the same simulated batches, only while the reclaim's builder is present
 *          (the vouchers are not even listed before). Every step is the program's to accept: a second keeper, or a
 *          retry, gets the program's refusal and nothing moves twice.
 * Version: 0.0.2 (Sprint 37: the vouchers listed by the caller, a USDC one left to reclaim-usdc.ts)
 * Sprint:  31 (keeper v5); 37 (lane s37a)
 */
import { Currency } from "@brot/sdk/read";
import { buildSettleEntry } from "@brot/sdk/tx";

import type { VoucherAt } from "./accounts-v5";
import type { Item } from "./landing";
import { reclaimSteps, type V5Step } from "./settle-plan-v5";
import { stepKey, type Step } from "./settle-plan";
import type { V5Builders } from "./v5-builders";

/** A v5 step's instruction, or null while its builder is absent (the step is off). */
export async function buildV5Step(step: V5Step, v5: V5Builders): Promise<Item | null> {
  const key = stepKey(step);
  if (step.kind === "sponsorPrize") {
    if (!v5.settleSponsorPrize) return null;
    return {
      key,
      kind: "sponsorPrize",
      ix: await v5.settleSponsorPrize({ campaign: step.campaign, sponsor: step.sponsor }),
    };
  }
  if (!v5.voucherReclaim) return null;
  return { key, kind: "voucherReclaim", ix: await v5.voucherReclaim({ voucher: step.voucher, loader: step.loader }) };
}

/** `settle_entry`: through the fee-vault builder once injected (Sprint 27), the SDK's current builder until then. */
export async function buildSettleEntryV5(step: Extract<Step, { kind: "settleEntry" }>, v5: V5Builders): Promise<Item> {
  const build = v5.settleEntry ?? buildSettleEntry;
  return { key: stepKey(step), kind: "settleEntry", ix: await build({ campaign: step.campaign, baker: step.baker }) };
}

/**
 * The cycle's voucher reclaims in SOL: the expired vouchers by the chain's clock, built, or nothing while the step is
 * off. Since Sprint 37 a USDC voucher is left to reclaim-usdc.ts (its token tail), which takes the same list.
 */
export async function reclaimItems(vouchers: readonly VoucherAt[], v5: V5Builders, now: bigint): Promise<Item[]> {
  if (!v5.voucherReclaim) return [];
  const items: Item[] = [];
  for (const step of reclaimSteps(
    vouchers.filter(({ voucher }) => voucher.currency !== Currency.Usdc),
    now,
  )) {
    const item = await buildV5Step(step, v5);
    if (item) items.push(item);
  }
  return items;
}
