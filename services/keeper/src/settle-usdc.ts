/**
 * Purpose: one settlement round of a USDC campaign (V5-PROGRAM-SPEC 1.0.10 §5.13; Sprint 29's open items 1 to 3 and
 *          Sprint 29b's open item 1, built in Sprint 37 lane s37a). The campaign's mint is read from its token vault
 *          (`["vault_token", campaign]`, the mint it opened with), then every recipient's ATA before anything is built:
 *          - a missing ATA whose payout the program would hold back (its simulation emits `PayoutReserved`) is opened
 *            first, paid by the keeper's wallet, so the payout lands instead of being reserved again each cycle;
 *          - a frozen or given-away ATA takes the escrow slots, and its step goes alone;
 *          - a recipient that may flip its ATA's owner goes alone too (state.ts);
 *          - every other step is landed in batches of at most `USDC_SETTLE_BATCH` (6 `settle_entry`, Sprint 29's
 *            measure: bytes, not compute, limit a USDC batch; 12 in SOL).
 *          A payout landed into an escrow is remembered for its release (escrows.ts). SOL campaigns never come here.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import type { Address } from "@solana/kit";
import { escrowAddress, vaultTokenAddress } from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { fetchMany } from "./chain";
import type { OpenCampaign } from "./campaigns";
import { landItems, type Item, type ItemResult, type LandingContext } from "./landing";
import { log as journal } from "./log";
import type { SettleContext } from "./settle";
import type { Step } from "./settle-plan";
import { buildUsdcStep, payoutsOf } from "./usdc-build";
import { ESCROW_SLOT_REFUSALS, landAlone, openAtas, reservedIn, simulated } from "./usdc-land";
import { createUsdcState, flipped, observe, type UsdcState } from "./usdc-state";
import { mintOf, payeeOf, type Payee } from "./usdc-token";

/** `settle_entry` per USDC transaction, at most: 6 fit 1,232 bytes with the budget instructions, 7 do not (Sprint 29). */
export const USDC_SETTLE_BATCH = 6;

/** The landing of a USDC batch: the configured size, capped at `USDC_SETTLE_BATCH` (12 stay allowed in SOL). */
export const usdcLanding = (landing: LandingContext): LandingContext => ({
  ...landing,
  batchMax: Math.min(landing.batchMax, USDC_SETTLE_BATCH),
});

/** The mint a campaign's or a voucher's token vault holds, or null when it has none (not a USDC holder). */
export async function holderMint(ctx: SettleContext, holder: Address): Promise<Address | null> {
  const at = await vaultTokenAddress(holder);
  const { accounts } = await fetchMany(ctx.landing.rpc, [at]);
  return mintOf(accounts.get(at) ?? null);
}

/** Each wallet's payee, read at its ATA of `mint`. */
export async function payeesOf(ctx: SettleContext, wallets: readonly Address[], mint: Address) {
  const atas = await Promise.all(wallets.map((wallet) => ataAddress(wallet, mint)));
  const { accounts } = await fetchMany(ctx.landing.rpc, atas);
  return new Map<string, Payee>(wallets.map((w, i) => [w, payeeOf(accounts.get(atas[i]!) ?? null, w, mint)]));
}

/** An item sent with escrow slots: the step and the wallets whose payout moves into their escrow. */
type Moved = { step: Step; escrow: ReadonlySet<string> };

/** Remembers the escrows that landed items moved units into, for their release. */
export async function rememberEscrows(
  state: UsdcState,
  mint: Address,
  results: readonly ItemResult[],
  moved: Map<string, Moved>,
) {
  for (const result of results) {
    const sent = moved.get(result.key);
    if (result.outcome !== "landed" || !sent) continue;
    for (const { wallet, source } of payoutsOf(sent.step)) {
      if (sent.escrow.has(wallet))
        state.escrows.set(await escrowAddress(source, wallet, mint), { source, recipient: wallet, mint });
    }
  }
}

/** The round's steps of `at`, a USDC campaign, landed; one result per item sent, ATA openings included. */
export async function landUsdc(ctx: SettleContext, at: OpenCampaign, steps: readonly Step[]): Promise<ItemResult[]> {
  const state = ctx.usdc ?? createUsdcState();
  const mint = await holderMint(ctx, at.address);
  if (!mint) {
    (ctx.log ?? journal)("usdc-no-vault", { campaign: at.address, detail: "no token vault: nothing built" });
    return [];
  }
  const wallets = [...new Set(steps.flatMap((step) => payoutsOf(step).map((p) => p.wallet)))];
  const payees = await payeesOf(ctx, wallets, mint);
  const results = await openOwed(ctx, steps, mint, payees);
  const byKey = new Map<string, Step>();
  const moved = new Map<string, Moved>();
  const batch: Item[] = [];
  const alone: { step: Step; item: Item }[] = [];
  for (const step of steps) {
    const payouts = payoutsOf(step);
    const goesAlone = payouts.map((p) => observe(state, p.source, p.wallet, payees.get(p.wallet)!)).some(Boolean);
    const escrow = new Set(payouts.filter((p) => payees.get(p.wallet) === "escrow").map((p) => p.wallet as string));
    const item = await buildUsdcStep(step, mint, escrow);
    byKey.set(item.key, step);
    if (escrow.size > 0) moved.set(item.key, { step, escrow });
    if (goesAlone) alone.push({ step, item });
    else batch.push(item);
  }
  if (batch.length > 0) {
    const batched = await landItems(usdcLanding(ctx.landing), batch);
    results.push(...batched);
    for (const r of batched) {
      if (r.outcome !== "refused" || !ESCROW_SLOT_REFUSALS.has(r.detail ?? "")) continue;
      for (const p of payoutsOf(byKey.get(r.key)!)) flipped(state, p.source, p.wallet);
    }
  }
  for (const { step, item } of alone) {
    const retry = async (refusal: string): Promise<Item | null> => {
      for (const p of payoutsOf(step)) flipped(state, p.source, p.wallet);
      if (refusal === "TokenTailNotExpected") {
        moved.delete(item.key);
        return buildUsdcStep(step, mint, new Set());
      }
      const fresh = await payeesOf(
        ctx,
        payoutsOf(step).map((p) => p.wallet),
        mint,
      );
      const escrow = new Set([...fresh].filter(([, payee]) => payee === "escrow").map(([wallet]) => wallet));
      if (escrow.size === 0) return null;
      moved.set(item.key, { step, escrow });
      return buildUsdcStep(step, mint, escrow);
    };
    results.push(...(await landAlone(ctx, item, retry)));
  }
  await rememberEscrows(state, mint, results, moved);
  return results;
}

/**
 * Opens the missing ATAs of the payouts the program would hold back: each step with a recipient whose ATA is missing
 * is simulated, and only a `PayoutReserved` it emits (a payout above zero) opens that ATA, never one for nothing owed.
 */
async function openOwed(ctx: SettleContext, steps: readonly Step[], mint: Address, payees: Map<string, Payee>) {
  const owed = new Set<Address>();
  for (const step of steps.filter((s) => payoutsOf(s).some((p) => payees.get(p.wallet) === "reserve"))) {
    const sim = await simulated(ctx, [(await buildUsdcStep(step, mint, new Set())).ix]);
    for (const wallet of reservedIn(sim)) if (payees.get(wallet) === "reserve") owed.add(wallet as Address);
  }
  if (owed.size === 0) return [] as ItemResult[];
  const opened = await openAtas(ctx, owed, mint);
  for (const wallet of opened.opened) payees.set(wallet, "usable");
  return [...opened.results];
}
