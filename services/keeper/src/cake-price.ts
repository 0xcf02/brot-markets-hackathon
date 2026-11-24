/**
 * Purpose: a kind 19 Cake's price records at one moment (QUESTION-FORMATS-SPEC 1.0.3 section 3.4, K8): the first
 *          update at or after the moment for every feed due there, in one request to Pyth's service; its VAA posted and
 *          verified (pyth-post.ts); then, per subject, its update posted into a new account and `cake_record`ed in the
 *          same transaction, so one subject's refusal (`RecordAlreadyMade`: someone else recorded it) never reverts
 *          another's; then the encoded VAA closed, its rent back. A proof published more than 60 s after the moment
 *          is still the first one and is recorded: the Cake marks it stale and voids (`StaleFeed`, a house failure).
 *          The posted price accounts stay until their campaign leaves review and contest (stage 1 re-proves with
 *          them); price-accounts.ts reclaims them.
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake and kind 19)
 *
 * The keeper holds Pyth's service key only in its credential file (config-hermes.ts); without one it records no price
 * and says so (`cake_feed_unfetchable`), and any wallet may still record through the published script (section 3.4).
 */
import type { Address, Instruction, TransactionSigner } from "@solana/kit";

import { cakeRecordIx } from "./cake-ix";
import { landSteps } from "./cake-land";
import { feedHex, type Missing } from "./cake-rules";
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

export type PriceResult = {
  /** Subjects recorded, and subjects the program refused with the refusal's name (`RecordAlreadyMade`, …). */
  recorded: number[];
  refused: { subject: number; refusal: string }[];
  /** Subjects Pyth's answer did not prove (no update for the feed, or not the first at or after the moment). */
  unproven: number[];
  /** A step that did not land (the VAA, a send that expired): the whole moment is tried again later. */
  failed: string | null;
  /** Posted price accounts, by subject. */
  posted: Map<number, Address>;
};

const sameFeed = (a: ArrayLike<number>, b: ArrayLike<number>) => feedHex(a) === feedHex(b);

/** The posting and recording steps for `due`, from Pyth's answer `update` (exported for the tests). */
export async function priceSteps(
  deps: Omit<PriceDeps, "hermes">,
  cake: Address,
  owner: Address,
  at: bigint,
  due: readonly Missing[],
  update: AccumulatorUpdate,
) {
  const payer = deps.landing.payer;
  const vaa = await deps.newSigner();
  const set = await guardianSet(guardianSetIndex(update.vaa));
  const fits = (ixs: Instruction[]) => wireSize(payer, ixs) <= TX_BYTES;
  const vaaSteps = await vaaGroups(payer, vaa, update.vaa, await deps.rent(VAA_START + update.vaa.length), set, fits);
  const records: { subject: number; account: Address; step: Instruction[] }[] = [];
  const unproven: number[] = [];
  for (const d of due) {
    const u = update.updates.find((x) => sameFeed(x.parsed.feedId, d.feedId!));
    if (!u || !firstAt(u.parsed, at)) {
      unproven.push(d.subject);
      continue;
    }
    const account = await deps.newSigner();
    const post = await postUpdateIx(payer, vaa.address, u, account, deps.treasuryId());
    const record = await cakeRecordIx(cake, owner, d.what, 2 ** d.subject, [account.address]);
    records.push({ subject: d.subject, account: account.address, step: [post, record] });
  }
  return { vaaSteps, records, unproven, close: [closeEncodedVaaIx(payer, vaa.address)] };
}

/** Records `due`, every price record of `cake` at moment `at` (one `what`), in the order above. */
export async function recordPricesAt(
  deps: PriceDeps,
  cake: Address,
  owner: Address,
  at: bigint,
  due: readonly Missing[],
): Promise<PriceResult> {
  const result: PriceResult = { recorded: [], refused: [], unproven: [], failed: null, posted: new Map() };
  const feeds = [...new Set(due.map((d) => feedHex(d.feedId!)))];
  const update = await deps.hermes.updateAt(feeds, at);
  const steps = await priceSteps(deps, cake, owner, at, due, update);
  result.unproven = steps.unproven;
  if (steps.records.length === 0) return result;
  const key = `cake:${cake}:${at}`;
  const posted = await landSteps(deps.landing, "pythPost", `${key}:vaa`, steps.vaaSteps);
  if (posted.ok !== true) {
    result.failed = posted.ok === "wouldSend" ? null : `the VAA: ${posted.detail}`;
    return result;
  }
  for (const r of steps.records) {
    const landed = await landSteps(deps.landing, "cakeRecord", `${key}:${r.subject}`, [r.step]);
    if (landed.ok === true) {
      result.recorded.push(r.subject);
      result.posted.set(r.subject, r.account);
    } else if (landed.ok === false && landed.refusal)
      result.refused.push({ subject: r.subject, refusal: landed.refusal });
    else if (landed.ok === false) result.failed = `subject ${r.subject}: ${landed.detail}`;
  }
  const closed = await landSteps(deps.landing, "pythPost", `${key}:close`, [steps.close]);
  if (closed.ok === false) result.failed ??= `closing the VAA: ${closed.detail}`;
  return result;
}
