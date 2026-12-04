/**
 * Purpose: the page of a pot's stage-1 re-read (QUESTION-FORMATS-SPEC 1.0.5 sections 7.8 and 13; Sprint 55, lane qs, held to
 *          `instructions/pots/pot_reread.rs` and `reread_race.rs`): which records `pot_reread` proves, in what order, from the cursor the Pot keeps,
 *          and the proofs to offer for them. A Cake whose every subject is a Pyth price is re-proven record by record: each recorded
 *          baseline at `opens_at`, each recorded measure at the `deadline_at` (a race's measure at its own touch's minute, `event_at`), subject
 *          by subject, a baseline before its measure. Any other Cake (a counter, a stake pool, the Clock, a stamp) has nothing a later
 *          read can prove: the program escalates it, so its page carries no proof and is never "proofless". A page names at most
 *          `PAGE_PROOFS` records; on the page that completes them, a race's touch that the book lacked (`scan.late`, race-land.ts, kept in the
 *          state file until the pot is final: race-state.ts `lateKept`) is offered after them as the program's search proof, its proof account
 *          found again from the chain after a restart (`searchProof`). The proofs themselves are found as a kind 19 re-read's (stage1-proofs.ts).
 * Version: 0.2.0 (Sprint 56's fix round: the search proof found again, a late that fits no subject dropped; 0.1.0)
 * Sprint:  55 (lane qs: the stage-1 route); 56
 */
import type { Address } from "@solana/kit";
import { Format, type Cake, type SolanaRpc } from "@brot/sdk/read";

import type { CakeMemory } from "./cake-memory";
import { proofKey, type PriceDeps } from "./cake-price";
import { BASELINE, bit, feedHex, isPriceSource, MEASURE } from "./cake-rules";
import type { PotAt } from "./pot-chain";
import type { Need } from "./price-accounts";
import { lateFits } from "./race-vet";
import { proofsFor } from "./stage1-proofs";

/** Most records a page names: the spec's budget, 80,000 CU a proof under 1.2 M CU (section 13). */
export const PAGE_PROOFS = 14;

const used = (cake: Cake) => cake.subjects.slice(0, Math.min(cake.subjectCount, cake.subjects.length));
/** Whether a later read can prove the Cake's records: every subject a Pyth price (and at least one). */
export const priceOnly = (cake: Cake): boolean =>
  used(cake).length > 0 && used(cake).every((s) => isPriceSource(s.source));

/** Every recorded record's need, in the program's order. */
export function recordNeeds(cake: Cake): Need[] {
  const out: Need[] = [];
  for (const [i, s] of used(cake).entries())
    for (const what of [BASELINE, MEASURE] as const) {
      if (Math.floor(cake.recorded / bit(i, what)) % 2 === 0) continue;
      const measureAt = cake.format === Format.Race ? cake.records[i]!.eventAt : cake.content.deadlineAt;
      out.push({ feed: feedHex(s.feedId), at: what === BASELINE ? cake.content.opensAt : measureAt });
    }
  return out;
}

export type PagePlan = {
  /** The accounts to offer after the listed slots: the page's proofs, then a search proof when one is held. */
  proofs: Address[];
  /** A price Cake whose proofs could not all be had: the page goes with none and the program escalates (decision 21). */
  proofless: boolean;
  /** A search proof for a touch the book lacked is in `proofs`. */
  searched: boolean;
  /** The page names the last records (the Cake's remaining records fit it). */
  last: boolean;
};

/**
 * The account that proves the touch the book lacked: the keeper's own posted one when it holds it, else found again as a record's proof is
 * (its own posted accounts, then those the Cake's `cake_record` transactions named, then posted again when it may send), because after a restart
 * the proofs the keeper held are gone. `undefined` when it cannot be had: the page then goes without a search, never fails for it.
 */
async function searchProof(
  o: { deps: PriceDeps | null; rpc: SolanaRpc; writer: Address; memory: CakeMemory; mayPost: boolean },
  cakeAt: Address,
  cake: Cake,
  late: { subject: number; minute: bigint },
): Promise<Address | undefined> {
  const feed = feedHex(cake.subjects[late.subject]!.feedId);
  const kept = o.memory.proofs.get(proofKey(feed, late.minute));
  if (kept) return kept;
  const found = await proofsFor(o.deps, o.rpc, o.writer, cakeAt, [{ feed, at: late.minute }], o.mayPost).catch(
    () => null,
  );
  return found?.[0];
}

/** The proofs of the page the pot's cursor is at; `null` proofs from the finder is `proofless`. */
export async function planPage(
  o: { deps: PriceDeps | null; rpc: SolanaRpc; writer: Address; memory: CakeMemory; mayPost: boolean },
  at: PotAt,
): Promise<PagePlan> {
  const cake = at.cake!;
  if (!priceOnly(cake)) return { proofs: [], proofless: false, searched: false, last: true };
  const rest = recordNeeds(cake).slice(at.pot.stageOneCursor);
  const last = rest.length <= PAGE_PROOFS;
  const found = await proofsFor(o.deps, o.rpc, o.writer, at.cakeAt, rest.slice(0, PAGE_PROOFS), o.mayPost);
  if (found === null) return { proofs: [], proofless: true, searched: false, last };
  const held = last && cake.format === Format.Race ? o.memory.race.get(String(at.cakeAt))?.late : null;
  const late = held && lateFits(cake, held) ? held : null; // a hint that fits no subject of the Cake is never used, and never throws
  const search = late ? await searchProof(o, at.cakeAt, cake, late) : undefined;
  return { proofs: search ? [...found, search] : found, proofless: false, searched: search !== undefined, last };
}
