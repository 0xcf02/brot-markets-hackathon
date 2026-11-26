/**
 * Purpose: how the keeper lands its USDC acts (Sprint 37, lane s37a): a simulation through the SDK, whose decoded
 *          events say which payout the program would hold back (`PayoutReserved`, event 40); and one instruction landed
 *          alone, tried once more with the other escrow slots when the program refuses the ones passed
 *          (`EscrowRequired`: the ATA froze or changed hands since it was read; `TokenTailNotExpected`: a slot no
 *          recipient needs, a payout of zero). A refusal of the slots is known by its code, whether the simulation
 *          refused it or the cluster failed the landed transaction on it. The keeper never opens an ATA
 *          [FD 2026-10-31, Ronaldo; to review with the partners].
 * Version: 0.2.0 (Sprint 37's fix round: no ATA opening; the refusals by code, refused or failed)
 * Sprint:  37 (lane s37a)
 */
import type { Instruction } from "@solana/kit";
import { simulate, type Simulation } from "@brot/sdk/tx";

import { landItems, type Item, type ItemResult } from "./landing";
import type { SettleContext } from "./settle";
import { buildMessage } from "./send";

/** `EscrowRequired` and `TokenTailNotExpected`: the refusals a second try with the other slots can answer. */
export const ESCROW_REQUIRED = 6270;
export const TAIL_NOT_EXPECTED = 6264;

/** The program refused `r` for its escrow slots, in the simulation or on the cluster. */
export const slotRefusal = (r: ItemResult): number | null =>
  (r.outcome === "refused" || r.outcome === "failed") && (r.code === ESCROW_REQUIRED || r.code === TAIL_NOT_EXPECTED)
    ? r.code
    : null;

/** `ixs` simulated as the keeper would send them, events decoded by the SDK. */
export async function simulated(ctx: Pick<SettleContext, "landing">, ixs: Instruction[]): Promise<Simulation> {
  const rpc = ctx.landing.rpc;
  return simulate(rpc, await buildMessage(rpc, ctx.landing.payer, ixs));
}

/** The wallets a simulated payout held back (`PayoutReserved`): its recipient, and a co-creator owed a part. */
export function reservedIn(sim: Simulation): Set<string> {
  const held = new Set<string>();
  for (const event of sim.events) {
    if (event.name !== "PayoutReserved") continue;
    if (event.data.amount > 0n) held.add(event.data.recipient);
    if (event.data.coCreatorAmount > 0n) held.add(event.data.coCreator);
  }
  return held;
}

/**
 * Lands `item` alone, one instruction a transaction; when the program refuses its escrow slots, `retry` may give the
 * same step with the other slots (or null), landed alone too. Every result is returned, the refusal included.
 */
export async function landAlone(
  ctx: Pick<SettleContext, "landing">,
  item: Item,
  retry: (code: number) => Promise<Item | null>,
): Promise<ItemResult[]> {
  const alone = { ...ctx.landing, batchMax: 1 };
  const [first] = await landItems(alone, [item]);
  if (!first) return [];
  const code = slotRefusal(first);
  if (code === null) return [first];
  const again = await retry(code);
  return again ? [first, ...(await landItems(alone, [again]))] : [first];
}
