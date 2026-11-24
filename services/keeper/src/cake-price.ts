/**
 * Purpose: kind 19's price records at one moment (QUESTION-FORMATS-SPEC 1.0.3 section 3.4, K8), for every Cake due
 *          there at once (the fix round, red team M3) [ORCH 2026-11-24]: the proofs the keeper does not hold yet are
 *          the first updates at or after the moment, one request to Pyth's service for all their feeds, kept for the
 *          retries (cake-memory.ts); their VAA posted and verified (pyth-post.ts), then one account posted per feed and
 *          shared by every Cake that names it; the encoded VAA closed in a `finally`, whatever failed after its
 *          creation (red team M1). Then each record is its own `cake_record` naming the shared account, so one Cake's
 *          `RecordAlreadyMade` never reverts another's. A proof published more than 60 s after the moment is still
 *          the first one and is recorded: the Cake marks it and voids `StaleFeed`. An update that is not the first at
 *          or after the moment is never posted.
 * Version: 0.2.0 (the fix round: the moment batched across Cakes, the update and proofs kept, the VAA always closed;
 *          0.1.0, the first pass)
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import type { Address, Instruction, TransactionSigner } from "@solana/kit";

import { cakeRecordIx } from "./cake-ix";
import { landSteps } from "./cake-land";
import { feedHex, type What } from "./cake-rules";
import { TX_BYTES, wireSize, type LandingContext } from "./landing";
import { firstAt, guardianSetIndex, type AccumulatorUpdate, type HermesClient } from "./pyth-hermes";
import { closeEncodedVaaIx, guardianSet, postUpdateIx, vaaGroups, VAA_START } from "./pyth-post";

export type PriceDeps = {
  landing: LandingContext;
  hermes: HermesClient;
  /** The rent of an account of `space` bytes (the RPC's, cached by the caller). */
  rent: (space: number) => Promise<bigint>;
  /** A new keypair for the encoded VAA and each posted update. */
  newSigner: () => Promise<TransactionSigner>;
  /** The receiver's treasury to use (Pyth's clients pick one at random to spread the write locks). */
  treasuryId: () => number;
};

/** Where the proofs and fetched updates live between tries (cake-memory.ts's maps; a fresh pair for the script). */
export type ProofStore = { updates: Map<string, AccumulatorUpdate>; proofs: Map<string, Address> };

/** One record due at a moment. */
export type MomentItem = { cake: Address; owner: Address; subject: number; what: What; feed: string };

export type PostResult = {
  /** Feeds Pyth's answer did not prove (no update for the feed, or not the first at or after the moment). */
  unproven: string[];
  /** A step that did not land: the moment is tried again later, with the update kept. */
  failed: string | null;
  /** A dry run stopped at its first simulation. */
  wouldSend: boolean;
};

export const proofKey = (feed: string, at: bigint) => `${feed}:${at}`;

/** The posting steps of `feeds` at `at` from Pyth's answer `update` (exported for the tests). */
export async function proofSteps(
  deps: Omit<PriceDeps, "hermes">,
  at: bigint,
  feeds: readonly string[],
  update: AccumulatorUpdate,
) {
  const payer = deps.landing.payer;
  const vaa = await deps.newSigner();
  const set = await guardianSet(guardianSetIndex(update.vaa));
  const fits = (ixs: Instruction[]) => wireSize(payer, ixs) <= TX_BYTES;
  const vaaSteps = await vaaGroups(payer, vaa, update.vaa, await deps.rent(VAA_START + update.vaa.length), set, fits);
  const posts: { feed: string; account: Address; step: Instruction[] }[] = [];
  const unproven: string[] = [];
  for (const feed of feeds) {
    const u = update.updates.find((x) => feedHex(x.parsed.feedId) === feed);
    if (!u || !firstAt(u.parsed, at)) {
      unproven.push(feed);
      continue;
    }
    const account = await deps.newSigner();
    posts.push({
      feed,
      account: account.address,
      step: [await postUpdateIx(payer, vaa.address, u, account, deps.treasuryId())],
    });
  }
  return { vaaSteps, posts, unproven, close: [closeEncodedVaaIx(payer, vaa.address)] };
}

/** Posts every proof of `feeds` at `at` that `store` lacks: one request, one VAA, one account a feed. */
export async function postProofs(
  deps: PriceDeps,
  store: ProofStore,
  at: bigint,
  feeds: readonly string[],
): Promise<PostResult> {
  const result: PostResult = { unproven: [], failed: null, wouldSend: false };
  const missing = feeds.filter((f) => !store.proofs.has(proofKey(f, at)));
  if (missing.length === 0) return result;
  let update = store.updates.get(String(at));
  if (!update || missing.some((f) => !update!.updates.some((u) => feedHex(u.parsed.feedId) === f))) {
    update = await deps.hermes.updateAt(missing, at);
    store.updates.set(String(at), update);
  }
  const steps = await proofSteps(deps, at, missing, update);
  result.unproven = steps.unproven;
  if (steps.posts.length === 0) return result;
  const key = `moment:${at}`;
  let created = false;
  try {
    const posted = await landSteps(deps.landing, "pythPost", `${key}:vaa`, steps.vaaSteps);
    if (posted.ok === "wouldSend") return { ...result, wouldSend: true };
    created = true; // the creation passed its simulation and was sent: it may have landed
    if (posted.ok === false) return { ...result, failed: `the VAA: ${posted.detail}` };
    for (const p of steps.posts) {
      const landed = await landSteps(deps.landing, "pythPost", `${key}:${p.feed}`, [p.step]);
      if (landed.ok === true) store.proofs.set(proofKey(p.feed, at), p.account);
      else if (landed.ok === false) result.failed ??= `posting ${p.feed}: ${landed.detail}`;
    }
    return result;
  } finally {
    // Best effort, simulated first: a VAA that does not exist (its creation never landed) is not sent a close.
    if (created) await landSteps(deps.landing, "pythPost", `${key}:close`, [steps.close]).catch(() => null);
  }
}

/** One record: the Cake's `cake_record` naming the posted proof of its feed at its moment. */
export async function recordItem(landing: LandingContext, item: MomentItem, proof: Address) {
  const ix = await cakeRecordIx(item.cake, item.owner, item.what, 2 ** item.subject, [proof]);
  return landSteps(landing, "cakeRecord", `record:${item.cake}:${item.subject}:${item.what}`, [[ix]]);
}
