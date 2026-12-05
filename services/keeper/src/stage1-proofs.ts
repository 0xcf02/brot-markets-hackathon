/**
 * Purpose: the proofs of a kind 19 stage-1 re-read (QUESTION-FORMATS-SPEC 1.0.3 section 7.8; the fix round,
 *          coordinator H1 and L9, red team H3) [ORCH 2026-11-24, decision 21]: every recorded price record's K8 proof, in
 *          subject order, each baseline before its measure. Found first among the keeper's own posted accounts, then
 *          among the accounts the Cake's own `cake_record` transactions named (any wallet's, the published script's
 *          too: the program accepts any account that holds the unique proof), and only then posted again from Pyth's
 *          service through the checked path (cake-price.ts: the update must be the first at or after the moment, the
 *          VAA is capped and always closed), and only when the caller may send. `null` when one cannot be had: the
 *          contest then re-reads with none, which the program sends to stage 2 (contest.ts).
 * Version: 0.2.0 (Sprint 55: `proofsFor`, shared with a pot's page, pot-reread-page.ts; 0.1.0)
 * Sprint:  47 (lane qs: the fix round); 55
 */
import { getBase58Encoder, type Address } from "@solana/kit";
import {
  MAX_TRANSACTION_VERSION,
  PROGRAM_ID,
  PYTH_RECEIVER_ID,
  accountKeysOf,
  type Cake,
  type SolanaRpc,
} from "@brot/sdk/read";

import { postProofs, proofKey, type PriceDeps } from "./cake-price";
import { fetchMany } from "./chain";
import { listPosted, needsOf, parsePosted, proves, type Need, type Posted } from "./price-accounts";

/** How many of the Cake's own transactions are read for proofs others posted [PROP]. */
export const RECORD_TXS_READ = 20;
const CAKE_RECORD = 60;

type JsonTx = {
  transaction: {
    message: { accountKeys: string[]; instructions: { programIdIndex: number; accounts: number[]; data: string }[] };
  };
  meta: { err: unknown } | null;
};

/** The proof accounts the Cake's own `cake_record` transactions named, parsed (any poster's). */
export async function proofsFromRecords(rpc: SolanaRpc, cakeAt: Address): Promise<Posted[]> {
  const sigs = await rpc.getSignaturesForAddress(cakeAt, { limit: RECORD_TXS_READ }).send();
  const named = new Set<string>();
  for (const s of sigs.filter((x) => !x.err)) {
    const tx = (await rpc
      .getTransaction(s.signature, { encoding: "json", maxSupportedTransactionVersion: MAX_TRANSACTION_VERSION })
      .send()) as unknown as JsonTx | null;
    if (!tx || tx.meta?.err) continue;
    const keys = accountKeysOf(tx as never);
    for (const ix of tx.transaction.message.instructions) {
      if (keys[ix.programIdIndex] !== PROGRAM_ID || getBase58Encoder().encode(ix.data)[0] !== CAKE_RECORD) continue;
      for (const i of ix.accounts.slice(4)) named.add(keys[i]!);
    }
  }
  if (named.size === 0) return [];
  const { accounts } = await fetchMany(rpc, [...named]);
  return [...accounts].flatMap(([at, held]) => {
    const posted = held && held.owner === PYTH_RECEIVER_ID ? parsePosted(at as Address, held.data) : null;
    return posted ? [posted] : [];
  });
}

/** The proofs of `needs`, in order: the keeper's own posted accounts, then those the Cake's `cake_record` transactions named, then posted again. */
export async function proofsFor(
  deps: PriceDeps | null,
  rpc: SolanaRpc,
  writer: Address,
  cakeAt: Address,
  needs: readonly Need[],
  mayPost: boolean,
): Promise<Address[] | null> {
  if (needs.length === 0) return [];
  const known = await listPosted(rpc, writer);
  const found = needs.map((n) => known.find((p) => proves(p, n))?.address ?? null);
  if (found.some((f) => f === null)) {
    const others = await proofsFromRecords(rpc, cakeAt);
    needs.forEach((n, i) => (found[i] ??= others.find((p) => proves(p, n))?.address ?? null));
  }
  for (const [i, n] of needs.entries()) {
    if (found[i]) continue;
    if (!deps || !mayPost) return null;
    const store = { updates: new Map(), proofs: new Map<string, Address>() };
    const posted = await postProofs(deps, store, n.at, [n.feed]);
    const account = store.proofs.get(proofKey(n.feed, n.at));
    if (!account || posted.failed) return null;
    found[i] = account;
  }
  return found as Address[];
}

/** A kind 19 Cake's recorded price records' proofs, in subject order (`needsOf`). */
export const rereadProofs = (
  deps: PriceDeps | null,
  rpc: SolanaRpc,
  writer: Address,
  cakeAt: Address,
  cake: Cake,
  mayPost: boolean,
): Promise<Address[] | null> => proofsFor(deps, rpc, writer, cakeAt, needsOf(cake, true), mayPost);
