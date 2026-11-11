/**
 * Purpose: a USDC voucher's reclaim (V5-PROGRAM-SPEC 1.0.10 §5.8, §5.13; Sprint 37 lane s37a): past its expiry by the
 *          chain's clock, its units go back to its stored loader's ATA while that loader still holds the role (the
 *          admin, or the config's voucher authority), and to the fee vault's token account otherwise, as the program
 *          decides. A reclaim has no reserve path (`RecipientTokenUnusable`), and the keeper never opens an ATA
 *          [FD 2026-10-31, Ronaldo; to review with the partners]: a reclaim to a missing ATA waits, re-checked each
 *          cycle by one read, until the loader (or anyone) opens it. A frozen or given-away ATA takes the escrow
 *          `["escrow", voucher, loader, mint]`. Each reclaim goes alone. The MVP's vouchers are in SOL: this runs only
 *          for a voucher loaded in USDC.
 *          A reclaim waiting for a missing ATA raises `payout_held` (red team RT-2).
 * Version: 0.2.1 (USDC on devnet: `payout_held`; 0.2.0, Sprint 37's fix round: no ATA opening; refusals by code)
 * Sprint:  37 (lane s37a)
 */
import type { Address } from "@solana/kit";
import { Currency, type GlobalConfig } from "@brot/sdk/read";

import type { VoucherAt } from "./accounts-v5";
import type { ItemResult } from "./landing";
import { log as journal } from "./log";
import type { SettleContext } from "./settle";
import type { Step } from "./settle-plan";
import { buildUsdcStep } from "./usdc-build";
import { landAlone, TAIL_NOT_EXPECTED } from "./usdc-land";
import { alertHeld } from "./settle-usdc";
import { holderMint, payeesOf, rememberEscrows } from "./usdc-read";
import { createUsdcState, flipped, hold, observe } from "./usdc-state";

const NONE = "11111111111111111111111111111111";

/** The stored loader still holds the power to load a voucher: the admin, or the voucher authority named now. */
export const holdsRole = (loader: Address, config: GlobalConfig) =>
  loader === config.admin || (config.roles.voucherAuthority !== NONE && loader === config.roles.voucherAuthority);

/** The expired USDC vouchers among `vouchers`, each reclaimed alone; one result per item sent. */
export async function reclaimUsdc(
  ctx: SettleContext,
  vouchers: readonly VoucherAt[],
  config: GlobalConfig | null,
  now: bigint,
): Promise<ItemResult[]> {
  if (!config) return []; // the destination depends on the config's roles: nothing is built without them
  const state = ctx.usdc ?? createUsdcState();
  const results: ItemResult[] = [];
  for (const { address, voucher } of vouchers) {
    if (voucher.currency !== Currency.Usdc || !(now > voucher.expiresAt)) continue;
    const step: Step = { kind: "voucherReclaim", voucher: address, loader: voucher.loadedBy };
    const key = `voucherReclaim:${address}`;
    if (!ctx.backoff.ready(key, (ctx.now ?? Date.now)())) continue;
    const mint = await holderMint(ctx, address);
    if (!mint) continue;
    const toFeeVault = !holdsRole(voucher.loadedBy, config);
    let escrow = new Set<string>();
    if (!toFeeVault) {
      const payee = (await payeesOf(ctx, [voucher.loadedBy], mint)).get(voucher.loadedBy)!;
      if (payee === "reserve") {
        if (!state.held.has(key))
          (ctx.log ?? journal)("payout-held", { step: key, detail: "the loader's ATA is missing" });
        hold(state, key, [voucher.loadedBy]);
        alertHeld(ctx, key, { voucher: address, recipients: 1 });
        continue;
      }
      state.held.delete(key);
      observe(state, address, voucher.loadedBy, payee);
      if (payee === "escrow") escrow = new Set([voucher.loadedBy]);
    }
    const item = await buildUsdcStep(step, mint, escrow, toFeeVault);
    const moved = new Map([[item.key, { step, escrow }]]);
    const sent = await landAlone(ctx, item, async (code) => {
      flipped(state, address, voucher.loadedBy);
      escrow = code === TAIL_NOT_EXPECTED ? new Set() : new Set([voucher.loadedBy]);
      moved.set(item.key, { step, escrow });
      return buildUsdcStep(step, mint, escrow, toFeeVault);
    });
    results.push(...sent);
    await rememberEscrows(state, mint, sent, moved);
  }
  return results;
}
