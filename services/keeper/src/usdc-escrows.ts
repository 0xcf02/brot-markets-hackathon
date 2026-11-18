/**
 * Purpose: the keeper's escrow releases (V5-PROGRAM-SPEC 1.0.10 §5.13; Sprint 29b's open item 1, built in Sprint 37
 *          lane s37a): every escrow the keeper knows of, read again with its recipient's ATA each cycle, is released
 *          (`escrow_release`, instruction 50, any wallet; the program pays the whole balance to the recipient's own ATA
 *          and returns the rent to the fee vault) once that ATA is usable, alone in its transaction. An escrow gone from
 *          the chain was released (by anyone) and is forgotten; a frozen one, or one whose recipient's ATA is missing,
 *          frozen or given away, waits. The keeper learns escrows from its own payouts into them (settle-usdc.ts) and
 *          from the indexer's owed escrows (`GET /api/v1/escrows`, paged at the indexer's own limit of 500 by `offset`),
 *          so a restart forgets none; each row's escrow must be the address its source, recipient and mint derive,
 *          and the chain is read before every release, so the indexer's list is a hint, never trusted. A keeper that
 *          settles, on a config with a USDC mint, refuses to start without `KEEPER_INDEXER_URL` (`requireIndexer`).
 *          `EscrowReleased` (event 42) is decoded from the release's simulation, for the log. Since the RPC audit
 *          (2026-11-18) the escrows and their ATAs come from the cycle's head batch unless this keeper sent something
 *          since (chain.ts's `readAgain`), and the event from the landing's own simulation, not a second one.
 * Version: 0.3.0 (RPC audit: the head batch, one simulation; 0.2.0, Sprint 37's fix round: paged at 500)
 * Sprint:  37 (lane s37a); RPC audit, 2026-11-18
 */
import { isAddress, type Address } from "@solana/kit";
import { escrowAddress } from "@brot/sdk/read";
import { buildEscrowRelease, ataAddress } from "@brot/sdk/tx";

import { readAgain, type ChainView } from "./chain";
import type { ItemResult } from "./landing";
import { log as journal } from "./log";
import type { SettleContext } from "./settle";
import { landAlone } from "./usdc-land";
import type { EscrowRef, UsdcState } from "./usdc-state";
import { escrowOpen, payeeOf } from "./usdc-token";

/** The indexer's page (its `PAGE_MAX`), its timeout, and at most this many pages a read (10,000 escrows). */
export const INDEXER_PAGE = 500;
const INDEXER_TIMEOUT_MS = 5_000;
const INDEXER_PAGES = 20;
const NONE = "11111111111111111111111111111111";

/**
 * Refuses to start a keeper that settles on a config with a USDC mint but cannot learn the escrows it did not open
 * itself (after a restart, or a payout another wallet sent) [PROP, the fix round: fail loud rather than forget].
 */
export function requireIndexer(settles: boolean, usdcMint: string | null, indexerUrl: string | undefined) {
  if (settles && usdcMint !== null && usdcMint !== NONE && !indexerUrl)
    throw new Error("KEEPER_INDEXER_URL is not set: the config has a USDC mint, and the keeper releases its escrows");
}

/** One page's rows: each field an address and the escrow its own derivation, or the row is skipped. */
async function checkedRows(items: unknown): Promise<[string, EscrowRef][]> {
  const rows: [string, EscrowRef][] = [];
  for (const row of Array.isArray(items) ? items.slice(0, INDEXER_PAGE) : []) {
    const { escrow, source, recipient, mint } = (row ?? {}) as Record<string, unknown>;
    const fields = [escrow, source, recipient, mint];
    if (!fields.every((f) => typeof f === "string" && isAddress(f))) continue;
    const ref = { source, recipient, mint } as EscrowRef;
    if ((await escrowAddress(ref.source, ref.recipient, ref.mint)) !== escrow) continue;
    rows.push([escrow as string, ref]);
  }
  return rows;
}

/** Adds the indexer's owed escrows to `state`, page by page; a failure is logged and keeps what was read. */
export async function seedFromIndexer(state: UsdcState, base: string, log = journal): Promise<number> {
  let added = 0;
  try {
    for (let page = 0; page < INDEXER_PAGES; page++) {
      const url = new URL(`/api/v1/escrows?limit=${INDEXER_PAGE}&offset=${page * INDEXER_PAGE}`, base);
      const answer = await fetch(url, { signal: AbortSignal.timeout(INDEXER_TIMEOUT_MS) });
      if (!answer.ok) throw new Error(`the indexer answered ${answer.status}`);
      const items = ((await answer.json()) as { items?: unknown }).items;
      for (const [escrow, ref] of await checkedRows(items)) {
        if (!state.escrows.has(escrow)) added++;
        state.escrows.set(escrow, ref);
      }
      if (!Array.isArray(items) || items.length < INDEXER_PAGE) break;
    }
  } catch (error) {
    log("escrows-indexer-failed", { detail: error instanceof Error ? error.message : "Error" });
  }
  return added;
}

/** Releases every known escrow whose recipient's ATA is usable now; one result per item sent. */
export async function releaseEscrows(ctx: SettleContext, state: UsdcState, view?: ChainView): Promise<ItemResult[]> {
  const log = ctx.log ?? journal;
  const known = [...state.escrows.entries()];
  if (known.length === 0) return [];
  const atas = await Promise.all(known.map(([, ref]) => ataAddress(ref.recipient, ref.mint)));
  const { accounts } = await readAgain(ctx.landing.rpc, view, [...known.map(([escrow]) => escrow), ...atas]);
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
    const sent = await landAlone(ctx, item, async () => null);
    const released = sent[0]?.decoded?.find((event) => event.name === "EscrowReleased");
    if (released?.name === "EscrowReleased") {
      log("escrow-release", { escrow, amount: released.data.amount.toString() });
    }
    results.push(...sent);
    if (sent.some((r) => r.outcome === "landed")) state.escrows.delete(escrow);
  }
  return results;
}
