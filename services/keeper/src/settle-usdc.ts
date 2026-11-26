/**
 * Purpose: one settlement round of a USDC campaign (V5-PROGRAM-SPEC 1.0.10 §5.13; Sprint 29's open items 1 and 2 and
 *          Sprint 29b's open item 1, built in Sprint 37 lane s37a). The campaign's mint is read from its token vault
 *          (`["vault_token", campaign]`, the mint it opened with), then the ATA of every wallet a step pays now
 *          (usdc-build.ts's `payoutsDue`: a creator share only its parts above zero not yet settled), before anything
 *          is built:
 *          - a missing ATA: the keeper never opens one [FD 2026-10-31, Ronaldo; to review with the partners]. A step
 *            whose simulation would only hold the payout back (`PayoutReserved`) is held, not sent, and while the ATA
 *            stays missing it is neither sent nor simulated again: each cycle's batched read re-checks the ATA, and the
 *            step is sent once it exists (the recipient, or anyone, opens it). A missing ATA owed nothing is settled;
 *          - a frozen or given-away ATA takes the escrow slots, and its step goes alone;
 *          - a recipient that may flip its ATA's owner goes alone too (usdc-state.ts);
 *          - every other step is landed in batches of at most `USDC_SETTLE_BATCH` (6 `settle_entry`, Sprint 29's
 *            measure: bytes, not compute, limit a USDC batch; 12 in SOL).
 *          A landed reserve (the ATA closed between the read and the landing) is held the same way and is no progress
 *          (settle.ts). A payout landed into an escrow is remembered for its release. SOL campaigns never come here.
 *          Each held step raises `payout_held` while it waits (red team RT-2; the alerter's window spaces the lines).
 * Version: 0.2.1 (USDC on devnet: `payout_held`; 0.2.0, Sprint 37's fix round: no ATA opening, the held payouts)
 * Sprint:  37 (lane s37a)
 */
import type { Address } from "@solana/kit";

import type { OpenCampaign } from "./campaigns";
import { landItems, reservedOnly, type Item, type ItemResult, type LandingContext } from "./landing";
import { log as journal } from "./log";
import type { SettleContext } from "./settle";
import type { Step } from "./settle-plan";
import { buildUsdcStep, payoutsDue, type Payout } from "./usdc-build";
import { landAlone, reservedIn, simulated, slotRefusal, TAIL_NOT_EXPECTED } from "./usdc-land";
import { holderMint, payeesOf, rememberEscrows, type Moved } from "./usdc-read";
import { createUsdcState, flipped, hold, observe, type UsdcState } from "./usdc-state";
import type { Payee } from "./usdc-token";

/** `settle_entry` per USDC transaction, at most: 6 fit 1,232 bytes with the budget instructions, 7 do not (Sprint 29). */
export const USDC_SETTLE_BATCH = 6;

/** The landing of a USDC batch: the configured size, capped at `USDC_SETTLE_BATCH` (12 stay allowed in SOL). */
export const usdcLanding = (landing: LandingContext): LandingContext => ({
  ...landing,
  batchMax: Math.min(landing.batchMax, USDC_SETTLE_BATCH),
});

type Planned = { step: Step; due: Payout[]; item: Item };

/**
 * RT-2: `payout_held` while a step waits, keyed by its campaign (or voucher), so the alerter's window spaces one line
 * per source however many of its recipients close their accounts (the review's L-4); the step rides in the detail.
 */
export const alertHeld = (ctx: SettleContext, source: string, detail: Record<string, string | number>) =>
  ctx.alerter?.alert("payout_held", source, detail);

/**
 * True when `item` must wait for a missing ATA: held before and still missing (no simulation), or its simulation
 * holds a missing ATA's payout back. A step whose missing ATAs are owed nothing goes ahead.
 */
async function heldBack(
  ctx: SettleContext,
  state: UsdcState,
  p: Planned,
  payees: Map<string, Payee>,
  campaign: string,
) {
  const missing = p.due.filter((d) => payees.get(d.wallet) === "reserve").map((d) => d.wallet as string);
  const waiting = state.held.get(p.item.key);
  if (missing.length === 0) {
    state.held.delete(p.item.key);
    return false;
  }
  if (waiting && waiting.every((w) => payees.get(w) === "reserve")) {
    alertHeld(ctx, campaign, { step: p.item.key, recipients: waiting.length });
    return true;
  }
  const reserved = reservedIn(await simulated(ctx, [p.item.ix]));
  const held = missing.filter((w) => reserved.has(w));
  if (held.length === 0) return false;
  hold(state, p.item.key, held);
  (ctx.log ?? journal)("payout-held", { step: p.item.key, detail: "the recipient's ATA is missing: it waits" });
  alertHeld(ctx, campaign, { step: p.item.key, recipients: held.length });
  return true;
}

/** The round's steps of `at`, a USDC campaign, landed; one result per item sent. */
export async function landUsdc(ctx: SettleContext, at: OpenCampaign, steps: readonly Step[]): Promise<ItemResult[]> {
  const state = ctx.usdc ?? createUsdcState();
  const mint = await holderMint(ctx, at.address);
  if (!mint) {
    (ctx.log ?? journal)("usdc-no-vault", { campaign: at.address, detail: "no token vault: nothing built" });
    return [];
  }
  const dues = steps.map((step) => payoutsDue(step, at.campaign));
  const payees = await payeesOf(ctx, [...new Set(dues.flat().map((d) => d.wallet))], mint);
  const byKey = new Map<string, Planned>();
  const moved = new Map<string, Moved>();
  const [batch, alone]: [Item[], Planned[]] = [[], []];
  for (const [i, step] of steps.entries()) {
    const due = dues[i]!;
    const escrow = new Set(due.filter((d) => payees.get(d.wallet) === "escrow").map((d) => d.wallet as string));
    const planned = { step, due, item: await buildUsdcStep(step, mint, escrow) };
    if (await heldBack(ctx, state, planned, payees, at.address)) continue;
    byKey.set(planned.item.key, planned);
    if (escrow.size > 0) moved.set(planned.item.key, { step, escrow });
    if (due.map((d) => observe(state, d.source, d.wallet, payees.get(d.wallet)!)).some(Boolean)) alone.push(planned);
    else batch.push(planned.item);
  }
  const results: ItemResult[] = batch.length > 0 ? await landItems(usdcLanding(ctx.landing), batch) : [];
  for (const r of results) {
    if (slotRefusal(r) !== null) for (const d of byKey.get(r.key)!.due) flipped(state, d.source, d.wallet);
  }
  for (const planned of alone) {
    const { step, due, item } = planned;
    const retry = async (code: number): Promise<Item | null> => {
      for (const d of due) flipped(state, d.source, d.wallet);
      if (code === TAIL_NOT_EXPECTED) {
        moved.delete(item.key);
        return buildUsdcStep(step, mint, new Set());
      }
      const fresh = await payeesOf(
        ctx,
        due.map((d) => d.wallet),
        mint,
      );
      const escrow = new Set([...fresh].filter(([, payee]) => payee === "escrow").map(([wallet]) => wallet));
      if (escrow.size === 0) return null;
      moved.set(item.key, { step, escrow });
      return buildUsdcStep(step, mint, escrow);
    };
    results.push(...(await landAlone(ctx, item, retry)));
  }
  // A landed reserve (the ATA closed after the read) waits like a held one: it moved nothing.
  for (const r of results) if (r.outcome === "landed" && reservedOnly(r)) hold(state, r.key, walletsOf(byKey, r.key));
  await rememberEscrows(state, mint, results, moved);
  return results;
}

const walletsOf = (byKey: Map<string, Planned>, key: string): Address[] =>
  (byKey.get(key)?.due ?? []).map((d) => d.wallet);
