/**
 * Purpose: lands a list of keeper instructions (TP §3.5, "Transaction landing"): packs them in order into
 *          transactions that fit the 1,232-byte limit with the two compute-budget instructions and hold at most
 *          `batchMax` each; simulates each batch and, while it fails at an instruction, drops that instruction (the
 *          program's refusal is recorded against it by name) and simulates the rest again, so one failing instruction
 *          never sinks the others; then sets the compute limit from the simulation and the priority fee from
 *          `getRecentPrioritizationFees`, and sends through the gated path of send.ts. A dry run stops after the
 *          simulation. Each instruction gets one result. Since the RPC audit of 2026-11-18, a simulation fetches no
 *          blockhash (send.ts's `SIMULATION_LIFETIME`), and a landed item carries its events decoded, so a caller
 *          that logs an event's amount need not simulate the same instruction first.
 * Version: 0.3.2 (the fix round: the limit counts each opening of a batch; 0.3.1, Sprint 56: a house opening is simulated under its compute-unit limit; 0.3.0, Sprint 54: `laneOf`, a call's lane by what the transaction holds then; 0.2.0, RPC audit: no blockhash to simulate, the decoded events; 0.1.2, Sprint 37: the events by name)
 * Sprint:  07 carry-over (Sprint 06 DoD: transaction landing, "drop the failing instruction"); 16 (lane L16P)
 *
 * The keeper chooses no destination: every instruction comes from the SDK's builders with the addresses stored on
 * chain (settle-plan.ts). A batch the cluster then refuses fails whole (a transaction is atomic), and its items are
 * recorded as failed: the next cycle re-reads the chain and plans again, so nothing is paid twice.
 */
import { compileTransaction, getTransactionSize, type Instruction, type TransactionSigner } from "@solana/kit";
import { customErrorCode, errorName, type SolanaRpc } from "@brot/sdk/read";
import { simulate, type Simulation } from "@brot/sdk/tx";

import {
  budgetInstructions,
  mostUrgent,
  priorityPrice,
  sharedWritable,
  unitLimit,
  type FeePolicy,
  type TaskKind,
} from "./budget";
import type { Lane } from "./call-day";
import { onLane, type LaneClients } from "./day-wire";
import { openingTail } from "./landing-limit";
import { latestLifetime, messageWith, signAndSend, SIMULATION_LIFETIME, type Landed, type SendTiming } from "./send";

export type LandingContext = {
  rpc: SolanaRpc;
  payer: TransactionSigner;
  dryRun: boolean;
  fees: FeePolicy;
  /** Instructions per transaction, at most. */
  batchMax: number;
  timing?: SendTiming;
  /** Sprint 54, the keeper's day: one client a lane (day-wire.ts); absent: every call goes through `rpc`, as before. */
  lanes?: LaneClients;
  /**
   * Sprint 54's fix round (the red team's L1): the lane of a transaction's SEND (its fees, blockhash, send and status calls) by what it holds when it
   * is sent: a simulation drops a refused instruction, so a chunk planned with a finalization may be sent without one. The simulations ride `rpc`'s own
   * lane. Absent: every call rides `rpc`, as before.
   */
  laneOf?: (live: readonly Item[]) => Lane;
};
/** `ctx` with the lane `laneOf` gives for `live`; unchanged without one or without lanes. */
const holding = (ctx: LandingContext, live: readonly Item[]): LandingContext =>
  ctx.laneOf ? onLane(ctx, ctx.laneOf(live)) : ctx;

export type Item = { key: string; kind: TaskKind; ix: Instruction };
export type Outcome = "landed" | "wouldSend" | "refused" | "failed";
export type ItemResult = {
  key: string;
  kind: TaskKind;
  outcome: Outcome;
  detail: string | null;
  signature?: string;
  /** The program's custom error of a refused or failed item, when it is one (the settlement's invariant alert). */
  code?: number | null;
  /** Sprint 37: a landed or would-send item's events in its passing simulation, by name (a reserve says `PayoutReserved`). */
  events?: string[];
  /** The same events with their data (an amount for the log), so the caller does not simulate the item twice. */
  decoded?: Simulation["events"];
};

/** The wire limit of a version-0 transaction. */
export const TX_BYTES = 1_232;
const plain = (_: string, value: unknown) => (typeof value === "bigint" ? value.toString() : value);

/** The bytes a transaction of `ixs` takes on the wire with the two budget instructions (sizes do not vary). */
export function wireSize(payer: TransactionSigner, ixs: Instruction[]): number {
  const message = messageWith(payer, [...budgetInstructions(1n, 1n), ...ixs], SIMULATION_LIFETIME);
  return getTransactionSize(compileTransaction(message));
}

/** How many of `items`, from the front, fit one transaction (at least one, so an oversize item fails visibly). */
export function packCount(payer: TransactionSigner, items: readonly Item[], batchMax: number): number {
  let count = 1;
  while (count < Math.min(items.length, batchMax)) {
    const next = items.slice(0, count + 1).map((item) => item.ix);
    if (wireSize(payer, next) > TX_BYTES) break;
    count++;
  }
  return count;
}

/** The top-level instruction a failed simulation names (Kit parses the index as a bigint), or `null`. */
export function failedIndex(err: unknown): number | null {
  const raw = (err as { InstructionError?: readonly unknown[] } | null)?.InstructionError?.[0];
  const index = typeof raw === "bigint" ? Number(raw) : raw;
  return typeof index === "number" && Number.isInteger(index) ? index : null;
}

/** A landed failure, named when it is a program refusal: "AlreadySettled (6107): {...}". */
function failure(landed: Extract<Landed, { ok: false }>): string {
  const code = landed.err === undefined ? null : customErrorCode(landed.err);
  const name = code === null ? undefined : errorName(code);
  return name ? `${name} (${code}): ${landed.error}` : landed.error;
}

const why = (sim: Simulation) => sim.errorName ?? `simulation failed: ${JSON.stringify(sim.err ?? null, plain)}`;

/** Simulates `live` and drops failing instructions until the rest passes; returns the passing simulation. */
async function settleOnPassing(ctx: LandingContext, live: Item[], results: ItemResult[]): Promise<Simulation | null> {
  while (live.length > 0) {
    const ixs = live.map((item) => item.ix);
    // Sprint 56: a house opening's cost grows with its feed's place in the compiled list and can pass the 200,000 a simulation gets by default
    // (SDK opening-budget.ts), so the batch is simulated under its openings' limit (landing-limit.ts, for the whole batch), put LAST so that no
    // instruction's index moves; the units it then reports are what `sendPassing` sizes the real limit from.
    const tail = openingTail(live.map((item) => item.kind));
    const sim = await simulate(ctx.rpc, messageWith(ctx.payer, [...ixs, ...tail], SIMULATION_LIFETIME));
    if (sim.ok) return sim;
    const index = failedIndex(sim.err);
    if (index === null || index >= live.length) {
      // Not one instruction's refusal (an empty fee payer, a missing account): every item fails, nothing is sent.
      for (const item of live.splice(0)) {
        results.push({ ...meta(item), outcome: "failed", detail: why(sim), code: sim.errorCode });
      }
      return null;
    }
    const [dropped] = live.splice(index, 1);
    results.push({ ...meta(dropped!), outcome: "refused", detail: why(sim), code: sim.errorCode });
  }
  return null;
}

const meta = (item: Item) => ({ key: item.key, kind: item.kind });
/** The events instruction `i` emitted in `sim` (simulated without the budget instructions), by name and decoded. */
function eventsAt(sim: Simulation, i: number): Pick<ItemResult, "events" | "decoded"> {
  const decoded = sim.events.filter((e) => Number(e.key.ixIndex) === i);
  return { events: decoded.map((e) => e.name as string), decoded };
}

/** A landed item whose only effect was to hold its payout back (`PayoutReserved`): no progress (Sprint 37). */
export const reservedOnly = (r: ItemResult) =>
  (r.events?.length ?? 0) > 0 && r.events!.every((name) => name === "PayoutReserved");

/** The recent fees on what every instruction writes; an RPC error means none known, so the floor applies. */
async function recentFees(ctx: LandingContext, ixs: Instruction[]): Promise<bigint[]> {
  try {
    const shared = sharedWritable(ixs, ctx.payer.address);
    const fees = await ctx.rpc.getRecentPrioritizationFees(shared).send();
    return fees.map((fee) => BigInt(fee.prioritizationFee));
  } catch {
    return [];
  }
}

/**
 * Sends `live`, whose simulation `sim` passed, with the compute limit from that simulation and the priority fee of
 * its most urgent kind, through the gated send path. The caller has already decided to send (not a dry run).
 */
export async function sendPassing(ctx: LandingContext, live: readonly Item[], sim: Simulation): Promise<Landed> {
  const ixs = live.map((item) => item.ix);
  const limit = unitLimit(sim.unitsConsumed, ixs.length);
  const kind = mostUrgent(live.map((item) => item.kind));
  const price = priorityPrice(kind, await recentFees(ctx, ixs), limit, ctx.fees);
  const message = messageWith(ctx.payer, [...budgetInstructions(limit, price), ...ixs], await latestLifetime(ctx.rpc));
  return signAndSend(ctx.rpc, message, ctx.timing);
}

/** Lands `items` in order; one result per item. */
export async function landItems(ctx: LandingContext, items: readonly Item[]): Promise<ItemResult[]> {
  const results: ItemResult[] = [];
  let queue = [...items];
  while (queue.length > 0) {
    const live = queue.slice(0, packCount(ctx.payer, queue, ctx.batchMax));
    queue = queue.slice(live.length);
    const sim = await settleOnPassing(ctx, live, results);
    if (!sim || live.length === 0) continue;
    if (ctx.dryRun) {
      for (const [i, item] of live.entries())
        results.push({ ...meta(item), outcome: "wouldSend", detail: null, ...eventsAt(sim, i) });
      continue;
    }
    const landed = await sendPassing(holding(ctx, live), live, sim);
    for (const [i, item] of live.entries()) {
      results.push(
        landed.ok
          ? { ...meta(item), outcome: "landed", detail: null, signature: landed.signature, ...eventsAt(sim, i) }
          : {
              ...meta(item),
              outcome: "failed",
              detail: failure(landed),
              signature: landed.signature,
              code: landed.err === undefined ? null : customErrorCode(landed.err),
            },
      );
    }
  }
  return results;
}
