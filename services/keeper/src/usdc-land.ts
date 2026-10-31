/**
 * Purpose: how the keeper lands its USDC acts (Sprint 37, lane s37a): a simulation through the SDK, whose decoded
 *          events say which payout the program would hold back (`PayoutReserved`, event 40); the missing ATAs opened
 *          first, paid by the keeper's wallet (Sprint 29's open item 3); and one instruction landed alone, tried once
 *          more with the other escrow slots when the program refuses the ones passed (`EscrowRequired`: the ATA froze
 *          or changed hands since it was read; `TokenTailNotExpected`: a slot no recipient needs, a payout of zero).
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import type { Address, Instruction } from "@solana/kit";
import { ataAddress, simulate, type Simulation } from "@brot/sdk/tx";

import { landItems, type Item, type ItemResult } from "./landing";
import type { SettleContext } from "./settle";
import { buildMessage } from "./send";
import { buildCreateAta } from "./usdc-ata";

/** The refusals of a payout's escrow slots, which a second try with the other slots can answer. */
export const ESCROW_SLOT_REFUSALS: ReadonlySet<string> = new Set(["EscrowRequired", "TokenTailNotExpected"]);

/** `ixs` simulated as the keeper would send them, events decoded by the SDK. */
export async function simulated(ctx: SettleContext, ixs: Instruction[]): Promise<Simulation> {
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
 * Opens `owners`' missing ATAs of `mint` (`CreateIdempotent`, the keeper's wallet paying the rent), each once per
 * cycle and behind the step backoff; returns the results and the wallets whose ATA was opened.
 */
export async function openAtas(ctx: SettleContext, owners: Iterable<Address>, mint: Address) {
  const wall = (ctx.now ?? Date.now)();
  const items: Item[] = [];
  const wallets: Address[] = [];
  for (const wallet of new Set(owners)) {
    const key = `ataCreate:${await ataAddress(wallet, mint)}`;
    if (!ctx.backoff.ready(key, wall)) continue;
    items.push({ key, kind: "ataCreate", ix: await buildCreateAta(ctx.landing.payer.address, wallet, mint) });
    wallets.push(wallet);
  }
  const results = items.length > 0 ? await landItems(ctx.landing, items) : [];
  const opened = new Set(wallets.filter((_, i) => results.find((r) => r.key === items[i]!.key)?.outcome === "landed"));
  return { results, opened };
}

/**
 * Lands `item` alone, one instruction a transaction; when the program refuses its escrow slots, `retry` may give the
 * same step with the other slots (or null), landed alone too. Every result is returned, the refusal included.
 */
export async function landAlone(
  ctx: SettleContext,
  item: Item,
  retry: (refusal: string) => Promise<Item | null>,
): Promise<ItemResult[]> {
  const alone = { ...ctx.landing, batchMax: 1 };
  const [first] = await landItems(alone, [item]);
  if (!first) return [];
  if (first.outcome !== "refused" || !ESCROW_SLOT_REFUSALS.has(first.detail ?? "")) return [first];
  const again = await retry(first.detail!);
  return again ? [first, ...(await landItems(alone, [again]))] : [first];
}
