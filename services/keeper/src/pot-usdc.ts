/**
 * Purpose: a USDC pot's steps built and landed (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1 and 7.1; Sprint 50, lane qs; the
 *          pot's twin of settle-usdc.ts and usdc-build.ts, FD 2026-10-29: "não podemos travar a campanha por conta de uma
 *          wallet"). The mint is the pot's own (`Pot.mint`). Before anything is built, the ATA of every wallet a step pays
 *          is read in one batch (`payeesOf`): a frozen or given-away ATA takes the escrow slots (the payout moves into the
 *          wallet's escrow, released once its ATA is usable), and its step goes alone, as does a recipient that may flip its
 *          ATA's owner; a missing ATA is no reason to stop the pot: a step whose simulation would only hold a payout back
 *          (`PayoutReserved`) waits, alerted (`payout_held`), and a step that owes it nothing goes ahead; every other step
 *          is landed in batches of at most `USDC_SETTLE_BATCH`. The keeper never opens an ATA [FD 2026-10-31, Ronaldo]. A
 *          payout landed into an escrow is remembered for its release (`usdc-escrows.ts`). The steps that pay no wallet
 *          (the tally, the snapshot, the fee, the close) take the token tail and go in the same batches.
 * Version: 0.2.0 (the fix round: the held keys returned, a paid one dropped; 0.1.0)
 * Sprint:  50 (lane qs: the pot)
 */
import type { Address, Instruction } from "@solana/kit";
import { escrowAddress } from "@brot/sdk/read";
import {
  buildPotClose,
  buildPotCollectFee,
  buildPotFinalize,
  buildPotGuessRecount,
  buildPotSettleCreatorShare,
  buildPotSettleEntry,
  buildPotSettlePrize,
  buildPotSettleSponsorPrize,
  buildPotTally,
} from "@brot/sdk/tx";

import type { TaskKind } from "./budget";
import { landItems, reservedOnly, type Item, type ItemResult, type LandingContext } from "./landing";
import { potStepKey, type PotStep } from "./pot-plan";
import { USDC_SETTLE_BATCH } from "./settle-usdc";
import { landAlone, reservedIn, simulated, slotRefusal, TAIL_NOT_EXPECTED } from "./usdc-land";
import { payeesOf } from "./usdc-read";
import { flipped, hold, observe, type UsdcState } from "./usdc-state";
import type { Payee } from "./usdc-token";

const KINDS: Record<PotStep["kind"], TaskKind> = {
  tally: "tally",
  finalize: "finalize",
  guessRecount: "tally", // Sprint 52: the same budget as a tally (no deadline, the least a step pays)
  settleEntry: "settleEntry",
  collectFee: "collectFee",
  creatorShare: "creatorShare",
  settlePrize: "settlePrize",
  sponsorPrize: "sponsorPrize",
  close: "close",
};

/** Who `step` pays in tokens, in the order the program pays them. */
export function payeesOfStep(step: PotStep): Address[] {
  switch (step.kind) {
    case "settleEntry":
      return [step.baker];
    case "creatorShare":
      return [step.creator];
    case "settlePrize":
      return [step.recipient];
    case "sponsorPrize":
      return [step.sponsor];
    default:
      return [];
  }
}

/** The SDK's instruction for `step`; `usdc` the pot's mint (none in SOL), `escrow` whether its payee's payout is held. */
export async function buildPotStep(step: PotStep, mint: Address | null, escrow = false): Promise<Instruction> {
  const usdc = mint === null ? {} : { usdc: { mint } };
  const held = { ...usdc, escrow };
  switch (step.kind) {
    case "tally":
      return buildPotTally(step);
    case "finalize":
      return buildPotFinalize(step);
    case "guessRecount":
      // Sprint 53: every recount carries the claim (guess-recount-claim.ts); the builder's default of 0 is never relied on.
      if (step.radius === undefined) throw new Error("a pot_guess_recount without its claim");
      return buildPotGuessRecount({ pot: step.pot, radius: step.radius });
    case "settleEntry":
      return buildPotSettleEntry({ ...step, ...held });
    case "collectFee":
      return buildPotCollectFee({ ...step, ...usdc });
    case "creatorShare":
      return buildPotSettleCreatorShare({ ...step, ...held });
    case "settlePrize":
      return buildPotSettlePrize({ ...step, ...held });
    case "sponsorPrize":
      return buildPotSettleSponsorPrize({ ...step, ...held });
    case "close":
      return buildPotClose({ ...step, ...usdc });
  }
}

export const itemOf = async (step: PotStep, mint: Address | null, escrow = false): Promise<Item> => ({
  ...{ key: potStepKey(step), kind: KINDS[step.kind] },
  ix: await buildPotStep(step, mint, escrow),
});

type Context = {
  landing: LandingContext;
  usdc: UsdcState;
  alert?: (key: string, detail: Record<string, number | string>) => void;
};

/**
 * `steps` of the USDC pot `pot` (its `mint`), landed: one result per item sent, and the keys of the steps held for a
 * missing token account (neither simulated nor sent again here; pot-held.ts keeps them out of the next rounds).
 */
export async function landPotUsdc(ctx: Context, pot: Address, mint: Address, steps: readonly PotStep[]) {
  const holding: string[] = [];
  const wallets = [...new Set(steps.flatMap(payeesOfStep))];
  const payees = wallets.length > 0 ? await payeesOf(ctx, wallets, mint) : new Map();
  const batch: Item[] = [];
  const alone: { step: PotStep; item: Item; escrow: Set<string> }[] = [];
  const escrowed = new Map<string, Set<string>>();
  const dueOf = new Map<string, Address[]>();
  for (const step of steps) {
    const due = payeesOfStep(step);
    // A pot's payout to a closed or never-opened account takes the escrow as a frozen or given-away one does (Ronaldo,
    // 2026-11-25; instructions 71, 73, 74, 75), so no wallet holds an entry, the fee or the close. A program that does
    // not know the route yet answers `TokenTailNotExpected`: the retry below then holds the payout, as a campaign's.
    const escrow = new Set(due.filter((w) => payees.get(w) !== "usable") as string[]);
    const item = await itemOf(step, mint, escrow.size > 0);
    dueOf.set(item.key, due);
    if (escrow.size > 0) escrowed.set(item.key, escrow);
    const route = (w: Address): Payee => (payees.get(w) === "reserve" ? "escrow" : payees.get(w)!); // both go to escrow
    const solo = due.map((w) => observe(ctx.usdc, pot, w, route(w))).some(Boolean);
    if (solo) alone.push({ step, item, escrow });
    else batch.push(item);
  }
  const usdcLanding = { ...ctx.landing, batchMax: Math.min(ctx.landing.batchMax, USDC_SETTLE_BATCH) };
  const results: ItemResult[] = batch.length > 0 ? await landItems(usdcLanding, batch) : [];
  for (const r of results) {
    const step = steps.find((s) => potStepKey(s) === r.key);
    if (step && slotRefusal(r) !== null) for (const w of payeesOfStep(step)) flipped(ctx.usdc, pot, w);
  }
  for (const { step, item } of alone) {
    const retry = async (code: number): Promise<Item | null> => {
      for (const w of payeesOfStep(step)) flipped(ctx.usdc, pot, w);
      if (code === TAIL_NOT_EXPECTED) {
        escrowed.delete(item.key);
        const plain = await itemOf(step, mint, false);
        const reserved = reservedIn(await simulated(ctx, [plain.ix]));
        const missing = payeesOfStep(step).filter((w) => payees.get(w) === "reserve" && reserved.has(w));
        if (missing.length === 0) return plain;
        hold(ctx.usdc, item.key, missing); // the program holds it back: waits for the account, takes no place
        ctx.alert?.(pot, { step: item.key, recipients: missing.length });
        holding.push(item.key);
        return null;
      }
      const fresh = await payeesOf(ctx, payeesOfStep(step), mint);
      const held = payeesOfStep(step).some((w) => fresh.get(w) === "escrow");
      if (!held) return null;
      escrowed.set(item.key, new Set(payeesOfStep(step).filter((w) => fresh.get(w) === "escrow")));
      return itemOf(step, mint, true);
    };
    const landed = await landAlone(ctx, item, retry);
    // The slot refusal that led to a hold is no failed try of the step: it waits for the account instead.
    results.push(...landed.filter((r) => !(holding.includes(r.key) && r.outcome !== "landed")));
  }
  for (const r of results) {
    if (r.outcome === "landed" && reservedOnly(r)) {
      hold(ctx.usdc, r.key, dueOf.get(r.key) ?? []);
      holding.push(r.key);
    } else if (r.outcome === "landed") ctx.usdc.held.delete(r.key); // paid: no longer held
    const moved = escrowed.get(r.key);
    if (r.outcome !== "landed" || !moved) continue;
    for (const w of moved)
      ctx.usdc.escrows.set(await escrowAddress(pot, w as Address, mint), {
        source: pot,
        recipient: w as Address,
        mint,
      });
  }
  return { results, held: holding };
}
