/**
 * Purpose: what the keeper's pot duties remember across runs, in memory like the Cake duties' (cake-memory.ts) and with
 *          the same rule: a restart forgets it all and starts again from the chain, which loses nothing (Sprint 50, lane
 *          qs, the fix round: red team RT-1, RT-3, L6; coordinator H1; diff audit H1, M1, L4). Three things.
 *          The walk's cursor: the pots are walked in rotation from where the last run stopped, so a bound or a budget
 *          that cuts a run never cuts the same tail twice. The waits: a pot whose run listed its entries and sent
 *          nothing that moved it (every step held for a missing token account, or in its own back-off) waits, with the
 *          fingerprint of its account (its `seq`, which every event of the pot moves, and its Cake's state); it is not
 *          listed again until its wait is over, or its account changed, so a pot that only waits costs no read between
 *          its rechecks and takes no place of the run. The keys: every step key a pot took in the keeper's memories
 *          (its tries, a dry run's, its held payouts), so they are cleared when its account is gone or the question is
 *          opened again at the address (a standby never lands, so its keys would outlive the pot and meet the next
 *          opening's). A pot's escrows are not cleared here: they wait for their release (usdc-escrows.ts).
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import type { CakeMemory } from "./cake-memory";
import type { PotAt } from "./pot-chain";
import type { UsdcState } from "./usdc-state";

export type PotState = {
  /** The index in the run's list where the next walk starts. */
  cursor: number;
  /** A waiting pot's fingerprint when it began to wait. */
  waits: Map<string, string>;
  /** Each pot's opening and the keys its steps took (dry runs' included). */
  keys: Map<string, { opening: string; keys: Set<string> }>;
  /** The pots a `settle_invariant` was raised for (once each). */
  raised: Set<string>;
};

export const createPotState = (): PotState => ({ cursor: 0, waits: new Map(), keys: new Map(), raised: new Set() });

/** A waiting pot's back-off key in the memory (1 minute doubling to 30, as every task's). */
export const waitKey = (pot: string) => `potWait:${pot}`;
/** A dry run's key of a step: a standby simulates a step, which is not a try of it (L6). */
export const dryKey = (key: string) => `dry:${key}`;

/** What changed in a pot's account or its Cake: every event of the pot moves `seq`. */
export const fingerprint = (at: PotAt): string => `${at.pot.seq}:${at.cake?.state ?? "none"}`;

/** Remembers that `at`'s steps took `keys` in the memories. */
export function remember(state: PotState, at: PotAt, keys: Iterable<string>) {
  const opening = String(at.pot.opensAt);
  const held = state.keys.get(at.address);
  const entry = held && held.opening === opening ? held : { opening, keys: new Set<string>() };
  for (const key of keys) entry.keys.add(key);
  state.keys.set(at.address, entry);
}

/** Forgets what `pot` took in the memories: its step keys, its wait and its held payouts. */
export function forget(state: PotState, memory: CakeMemory, usdc: UsdcState | undefined, pot: string) {
  for (const key of state.keys.get(pot)?.keys ?? []) {
    memory.done(key);
    memory.done(dryKey(key));
    usdc?.held.delete(key);
  }
  memory.done(waitKey(pot));
  memory.done(`pot:${pot}`);
  state.keys.delete(pot);
  state.waits.delete(pot);
}

/** Clears the pots that are gone from `pots`, and the ones opened again at their address (another `opens_at`). */
export function clearGone(state: PotState, memory: CakeMemory, usdc: UsdcState | undefined, pots: readonly PotAt[]) {
  const now = new Map(pots.map((p) => [p.address as string, String(p.pot.opensAt)]));
  for (const [pot, { opening }] of [...state.keys]) if (now.get(pot) !== opening) forget(state, memory, usdc, pot);
  for (const pot of [...state.waits.keys()]) if (!now.has(pot)) forget(state, memory, usdc, pot);
}
