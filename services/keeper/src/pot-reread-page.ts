/**
 * Purpose: the page of a pot's stage-1 re-read (QUESTION-FORMATS-SPEC 1.0.5 sections 7.8 and 13; Sprint 55, lane qs, held to
 *          `instructions/pots/pot_reread.rs` and `reread_race.rs`): which records `pot_reread` proves, in what order, from the cursor the Pot keeps,
 *          and the proofs to offer for them. A Cake whose every subject is a Pyth price is re-proven record by record: each recorded
 *          baseline at `opens_at`, each recorded measure at the `deadline_at` (a race's measure at its own touch's minute, `event_at`), subject
 *          by subject, a baseline before its measure. Any other Cake (a counter, a stake pool, the Clock, a stamp) has nothing a later
 *          read can prove: the program escalates it, so its page carries no proof and is never "proofless". A page names at most
 *          `PAGE_PROOFS` records; on the page that completes them, a race's touch that the book lacked (`scan.late`, race-land.ts) is
 *          offered after them as the program's search proof. The proofs themselves are found as a kind 19 re-read's (stage1-proofs.ts).
 * Version: 0.1.0
 * Sprint:  55 (lane qs: the stage-1 route)
 */
import type { Address } from "@solana/kit";
import { Format, type Cake, type SolanaRpc } from "@brot/sdk/read";

import type { CakeMemory } from "./cake-memory";
import { proofKey, type PriceDeps } from "./cake-price";
import { BASELINE, bit, feedHex, isPriceSource, MEASURE } from "./cake-rules";
import type { PotAt } from "./pot-chain";
import type { Need } from "./price-accounts";
import { proofsFor } from "./stage1-proofs";

/** Most records a page names: the spec's budget, 80,000 CU a proof under 1.2 M CU (section 13). */
export const PAGE_PROOFS = 14;

const used = (cake: Cake) => cake.subjects.slice(0, Math.min(cake.subjectCount, cake.subjects.length));
/** Whether a later read can prove the Cake's records: every subject a Pyth price (and at least one). */
export const priceOnly = (cake: Cake): boolean => used(cake).length > 0 && used(cake).every((s) => isPriceSource(s.source));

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
  const late = last && cake.format === Format.Race ? o.memory.race.get(String(at.cakeAt))?.late : null;
  const search = late ? o.memory.proofs.get(proofKey(feedHex(cake.subjects[late.subject]!.feedId), late.minute)) : undefined;
  return { proofs: search ? [...found, search] : found, proofless: false, searched: search !== undefined, last };
}
