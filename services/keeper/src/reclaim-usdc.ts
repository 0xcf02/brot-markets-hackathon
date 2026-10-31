/**
 * Purpose: a USDC voucher's reclaim (V5-PROGRAM-SPEC 1.0.10 §5.8, §5.13; Sprint 37 lane s37a): past its expiry by the
 *          chain's clock, its units go back to its stored loader's ATA while that loader still holds the role (the
 *          admin, or the config's voucher authority), and to the fee vault's token account otherwise, as the program
 *          decides. A reclaim has no reserve path (`RecipientTokenUnusable`), so a missing ATA is opened first, paid by
 *          the keeper's wallet; a frozen or given-away one takes the escrow `["escrow", voucher, loader, mint]`. Each
 *          reclaim goes alone. The MVP's vouchers are in SOL: this runs only for a voucher loaded in USDC.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import type { Address } from "@solana/kit";
import { Currency, type GlobalConfig } from "@brot/sdk/read";

import type { VoucherAt } from "./accounts-v5";
import type { ItemResult } from "./landing";
import type { SettleContext } from "./settle";
import type { Step } from "./settle-plan";
import { buildUsdcStep } from "./usdc-build";
import { landAlone, openAtas } from "./usdc-land";
import { holderMint, payeesOf, rememberEscrows } from "./settle-usdc";
import { createUsdcState, flipped, observe } from "./usdc-state";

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
    if (!ctx.backoff.ready(`voucherReclaim:${address}`, (ctx.now ?? Date.now)())) continue;
    const mint = await holderMint(ctx, address);
    if (!mint) continue;
    const toFeeVault = !holdsRole(voucher.loadedBy, config);
    let escrow = new Set<string>();
    if (!toFeeVault) {
      let payee = (await payeesOf(ctx, [voucher.loadedBy], mint)).get(voucher.loadedBy)!;
      if (payee === "reserve") {
        const opened = await openAtas(ctx, [voucher.loadedBy], mint);
        results.push(...opened.results);
        if (!opened.opened.has(voucher.loadedBy)) continue;
        payee = "usable";
      }
      observe(state, address, voucher.loadedBy, payee);
      if (payee === "escrow") escrow = new Set([voucher.loadedBy]);
    }
    const item = await buildUsdcStep(step, mint, escrow, toFeeVault);
    const moved = new Map([[item.key, { step, escrow }]]);
    const sent = await landAlone(ctx, item, async (refusal) => {
      flipped(state, address, voucher.loadedBy);
      escrow = refusal === "TokenTailNotExpected" ? new Set() : new Set([voucher.loadedBy]);
      moved.set(item.key, { step, escrow });
      return buildUsdcStep(step, mint, escrow, toFeeVault);
    });
    results.push(...sent);
    await rememberEscrows(state, mint, sent, moved);
  }
  return results;
}
