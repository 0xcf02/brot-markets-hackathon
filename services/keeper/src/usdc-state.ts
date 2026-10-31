/**
 * Purpose: what the keeper remembers across cycles about USDC recipients (Sprint 37, lane s37a), in memory like its
 *          retry timers: each recipient's ATA as last read, the recipients that may flip their ATA's owner (given away
 *          now, a reading that moved between usable and escrow, or a payout refused for its escrow slots), which settle
 *          alone, one instruction a transaction (Sprint 29b's open item 1, the diff-audit's L-02: the escrow slots are
 *          strict, so one flip would fail a whole batch); the payouts held because their recipient's ATA is missing
 *          (the program would only reserve them: the keeper never opens an ATA, [FD 2026-10-31]), re-sent only once the
 *          ATA exists; and the escrows a payout moved units into, released once their recipient's ATA is usable
 *          (usdc-escrows.ts). Nothing here is a balance or a decision: the chain is read again before every act, and a
 *          restart forgets only what the indexer's owed escrows give back. Every collection is bounded.
 * Version: 0.2.0 (Sprint 37's fix round: the held payouts; a reserve becoming usable is no flip; bounded flips)
 * Sprint:  37 (lane s37a)
 */
import type { Address } from "@solana/kit";

import type { Payee } from "./usdc-token";

export type EscrowRef = { source: Address; recipient: Address; mint: Address };

export type UsdcState = {
  /** `${source}:${wallet}` of a recipient that may flip its ATA: it settles alone. */
  flips: Set<string>;
  /** The payee each `${source}:${wallet}` was last read as. */
  seen: Map<string, Payee>;
  /** Step keys held for a missing ATA, with the wallets whose ATA they wait for. */
  held: Map<string, readonly string[]>;
  /** The escrows to release, by escrow address. */
  escrows: Map<string, EscrowRef>;
};

/** Past this many entries, the oldest are forgotten (a forgotten hold is only simulated again). */
export const STATE_MAX = 50_000;

export const createUsdcState = (): UsdcState => ({
  flips: new Set(),
  seen: new Map(),
  held: new Map(),
  escrows: new Map(),
});

const keyOf = (source: Address, wallet: Address) => `${source}:${wallet}`;

/** Adds `key` to a bounded set or map, dropping the oldest entry past `STATE_MAX`. */
function bounded<K>(collection: Set<K> | Map<K, unknown>, key: K, value?: unknown) {
  collection.delete(key);
  if (collection instanceof Set) collection.add(key);
  else collection.set(key, value);
  if (collection.size > STATE_MAX) collection.delete(collection.keys().next().value!);
}

/**
 * Records `wallet`'s ATA as read now for `source`; true when its payout must go alone: it moves into an escrow (frozen
 * or given away, so its owner may give it back), its reading moved between usable and escrow since the last one, or it
 * flipped before. An ATA opened since (reserve to usable) is no flip.
 */
export function observe(state: UsdcState, source: Address, wallet: Address, payee: Payee): boolean {
  const key = keyOf(source, wallet);
  const before = state.seen.get(key);
  if (before !== undefined && before !== payee && (before === "escrow" || payee === "escrow"))
    bounded(state.flips, key);
  bounded(state.seen, key, payee);
  return payee === "escrow" || state.flips.has(key);
}

/** A payout to `wallet` was refused for its escrow slots: from now on it goes alone. */
export const flipped = (state: UsdcState, source: Address, wallet: Address) =>
  bounded(state.flips, keyOf(source, wallet));

/** Holds step `key` until every wallet of `wallets` has an ATA. */
export const hold = (state: UsdcState, key: string, wallets: readonly string[]) => bounded(state.held, key, wallets);
