/**
 * Purpose: the keeper's escrow releases (V5-PROGRAM-SPEC 1.0.10 §5.13; Sprint 29b's open item 1, built in Sprint 37
 *          lane s37a): every escrow the keeper knows of, read again with its recipient's ATA each cycle, is released
 *          (`escrow_release`, instruction 50, any wallet; the program pays the whole balance to the recipient's own ATA
 *          and returns the rent to the fee vault) once that ATA is usable, alone in its transaction. An escrow gone from
 *          the chain was released (by anyone) and is forgotten; a frozen one, or one whose recipient's ATA is missing,
 *          frozen or given away, waits. The keeper learns escrows from its own payouts into them (settle-usdc.ts) and,
 *          when `KEEPER_INDEXER_URL` is set, from the indexer's owed escrows (`GET /api/v1/escrows`), so a restart
 *          forgets none; the chain is read before every release, so the indexer's list is a hint, never trusted.
 *          `EscrowReleased` (event 42) is decoded from the release's simulation, for the log.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import { isAddress, type Address } from "@solana/kit";
import { buildEscrowRelease, ataAddress } from "@brot/sdk/tx";

import { fetchMany } from "./chain";
import type { ItemResult } from "./landing";
import { log as journal } from "./log";
import type { SettleContext } from "./settle";
import { landAlone, simulated } from "./usdc-land";
import type { EscrowRef, UsdcState } from "./usdc-state";
import { escrowOpen, payeeOf } from "./usdc-token";

/** The indexer's answer is read for 5 s at most, and at most this many escrows from it. */
const INDEXER_TIMEOUT_MS = 5_000;
const INDEXER_MAX = 1_000;

/** Adds the indexer's owed escrows to `state` (each field an address, or the row is skipped); a failure is logged. */
export async function seedFromIndexer(state: UsdcState, base: string, log = journal): Promise<number> {
  try {
    const answer = await fetch(new URL(`/api/v1/escrows?limit=${INDEXER_MAX}`, base), {
      signal: AbortSignal.timeout(INDEXER_TIMEOUT_MS),
    });
    if (!answer.ok) throw new Error(`the indexer answered ${answer.status}`);
    const body = (await answer.json()) as { items?: unknown };
    let added = 0;
    for (const row of Array.isArray(body.items) ? body.items.slice(0, INDEXER_MAX) : []) {
      const { escrow, source, recipient, mint } = (row ?? {}) as Record<string, unknown>;
      const fields = [escrow, source, recipient, mint];
      if (!fields.every((f) => typeof f === "string" && isAddress(f))) continue;
      if (!state.escrows.has(escrow as string)) added++;
      state.escrows.set(escrow as string, { source, recipient, mint } as EscrowRef);
    }
    return added;
  } catch (error) {
    log("escrows-indexer-failed", { detail: error instanceof Error ? error.name : "Error" });
    return 0;
  }
}

/** Releases every known escrow whose recipient's ATA is usable now; one result per item sent. */
export async function releaseEscrows(ctx: SettleContext, state: UsdcState): Promise<ItemResult[]> {
  const log = ctx.log ?? journal;
  const known = [...state.escrows.entries()];
  if (known.length === 0) return [];
  const atas = await Promise.all(known.map(([, ref]) => ataAddress(ref.recipient, ref.mint)));
  const { accounts } = await fetchMany(ctx.landing.rpc, [...known.map(([escrow]) => escrow), ...atas]);
  const results: ItemResult[] = [];
  for (const [i, [escrow, ref]] of known.entries()) {
    const held = accounts.get(escrow) ?? null;
    if (held === null) {
      state.escrows.delete(escrow); // released, by the keeper or anyone
      continue;
    }
    if (!escrowOpen(held, escrow as Address, ref.mint)) continue; // frozen, or not an escrow: it waits
    if (payeeOf(accounts.get(atas[i]!) ?? null, ref.recipient, ref.mint) !== "usable") continue;
    const key = `escrowRelease:${escrow}`;
    if (!ctx.backoff.ready(key, (ctx.now ?? Date.now)())) continue;
    const item = { key, kind: "escrowRelease" as const, ix: await buildEscrowRelease(ref) };
    const sim = await simulated(ctx, [item.ix]);
    const released = sim.events.find((event) => event.name === "EscrowReleased");
    if (released?.name === "EscrowReleased") {
      log("escrow-release", { escrow, amount: released.data.amount.toString() });
    }
    const sent = await landAlone(ctx, item, async () => null);
    results.push(...sent);
    if (sent.some((r) => r.outcome === "landed")) state.escrows.delete(escrow);
  }
  return results;
}
