/**
 * Purpose: the USDC sweep (V5-PROGRAM-SPEC 1.0.10 §5.13; Sprint 29's open item 1, Sprint 37 lane s37a): `sweep_fees`
 *          with a token tail moves the fee vault's token account of the config's mint to the fee recipient's ATA, once
 *          it holds at least `USDC_SWEEP_MIN_UNITS` and that ATA is usable (the sweep has neither reserve nor escrow:
 *          `RecipientTokenUnusable` otherwise, so the keeper waits and says so). Every destination is the config's.
 *          `TokenFeesSwept` (event 41) is decoded from the sweep's simulation, for the log. The keeper sweeps only the
 *          config's current mint; a mint the config set before keeps its fees until a sweep with that mint's tail,
 *          which any wallet may send [PROP]. Since the RPC audit (2026-11-18): both accounts come from the cycle's head
 *          batch unless this keeper sent something since (chain.ts's `readAgain`), so a cycle with nothing to sweep
 *          costs no call; and the event is read from the landing's own simulation, not from a second one before it.
 * Version: 0.2.0 (RPC audit: the head batch, one simulation; 0.1.0, Sprint 37)
 * Sprint:  37 (lane s37a); RPC audit, 2026-11-18
 */
import { feeVaultTokenAddress, type GlobalConfig } from "@brot/sdk/read";
import { ataAddress, buildSweepFees } from "@brot/sdk/tx";

import { readAgain, type ChainView } from "./chain";
import { onLane } from "./day-wire";
import { landItems, type ItemResult } from "./landing";
import { log as journal } from "./log";
import type { SettleContext } from "./settle";
import { payeeOf, unitsOf } from "./usdc-token";

/** No fee is spent on less than US$1 of fees (1,000,000 units of a six-decimal mint) [PROP]. */
export const USDC_SWEEP_MIN_UNITS = 1_000_000n;
const NONE = "11111111111111111111111111111111";

/** The USDC sweep of one cycle, when the config has a mint; one result per item sent. */
export async function sweepUsdc(ctx: SettleContext, config: GlobalConfig, view?: ChainView): Promise<ItemResult[]> {
  const mint = config.usdcMint;
  if (mint === NONE) return [];
  const log = ctx.log ?? journal;
  const [feeToken, to] = [await feeVaultTokenAddress(mint), await ataAddress(config.feeRecipient, mint)];
  const { accounts } = await readAgain(ctx.landing.rpc, view, [feeToken, to]);
  const units = unitsOf(accounts.get(feeToken) ?? null);
  if (units < USDC_SWEEP_MIN_UNITS) return [];
  if (payeeOf(accounts.get(to) ?? null, config.feeRecipient, mint) !== "usable") {
    log("sweep-usdc-waits", { mint, units: units.toString(), detail: "the fee recipient's ATA is not usable" });
    return [];
  }
  const key = `sweepToken:${mint}`;
  if (!ctx.backoff.ready(key, (ctx.now ?? Date.now)())) return [];
  const ix = await buildSweepFees({ feeRecipient: config.feeRecipient, usdc: { mint } });
  const results = await landItems(onLane(ctx.landing, "P"), [{ key, kind: "sweep", ix }]); // Sprint 54: the read above is the floor's (lane F), the send a payout's (P)
  const swept = results[0]?.decoded?.find((event) => event.name === "TokenFeesSwept");
  if (swept?.name === "TokenFeesSwept") log("token-fees-swept", { mint, amount: swept.data.amount.toString() });
  return results;
}
