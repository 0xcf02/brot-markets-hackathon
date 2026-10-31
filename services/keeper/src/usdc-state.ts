/**
 * Purpose: what the keeper remembers across cycles about USDC recipients (Sprint 37, lane s37a), in memory like its
 *          retry timers: each recipient's ATA as last read, the recipients that may flip their ATA's owner (given away
 *          now, a state that changed between two reads, or a payout refused for its escrow slots), which settle alone,
 *          one instruction a transaction (Sprint 29b's open item 1, the diff-audit's L-02: the escrow slots are strict,
 *          so one flip would fail a whole batch); and the escrows a payout moved units into, released once their
 *          recipient's ATA is usable (escrows.ts). Nothing here is a balance or a decision: the chain is read again
 *          before every act, and a restart forgets only what the indexer's owed escrows give back (escrows.ts).
 * Version: 0.1.0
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
  /** The escrows to release, by escrow address. */
  escrows: Map<string, EscrowRef>;
};

/** Past this many recipients read, the oldest readings are forgotten (a flip already seen stays). */
const SEEN_MAX = 50_000;

export const createUsdcState = (): UsdcState => ({ flips: new Set(), seen: new Map(), escrows: new Map() });

const keyOf = (source: Address, wallet: Address) => `${source}:${wallet}`;

/**
 * Records `wallet`'s ATA as read now for `source`; true when its payout must go alone: it moves into an escrow (frozen
 * or given away, so its owner may give it back), its state changed since the last read, or it flipped before.
 */
export function observe(state: UsdcState, source: Address, wallet: Address, payee: Payee): boolean {
  const key = keyOf(source, wallet);
  const before = state.seen.get(key);
  if (before !== undefined && before !== payee) state.flips.add(key);
  state.seen.delete(key);
  state.seen.set(key, payee);
  if (state.seen.size > SEEN_MAX) state.seen.delete(state.seen.keys().next().value!);
  return payee === "escrow" || state.flips.has(key);
}

/** A payout to `wallet` was refused for its escrow slots: from now on it goes alone. */
export const flipped = (state: UsdcState, source: Address, wallet: Address) => state.flips.add(keyOf(source, wallet));
