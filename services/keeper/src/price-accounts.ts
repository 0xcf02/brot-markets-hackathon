/**
 * Purpose: the price accounts and encoded VAAs the keeper holds for kind 19 Cakes (QUESTION-FORMATS-SPEC 1.0.3 sections
 *          3.4 and 7.8): its posted price accounts found by one `getProgramAccounts` of the receiver filtered by size and
 *          write authority (the keeper), so a restart forgets none; kept while a campaign open, in review or contested
 *          still needs the proof one holds (stage 1 re-proves each price record with K8's unique proof), then reclaimed
 *          (`reclaim_rent`: the rent back to the keeper) [PROP]; any posted account parsed into what it proves; and,
 *          since the fix round (red team M1), the encoded VAAs the keeper still owns, found the same way under
 *          Wormhole and closed (a close that failed after its creation landed).
 * Version: 0.2.0 (the fix round: the VAA sweep, the parse shared with stage 1; 0.1.0, the first pass)
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import { createHash } from "node:crypto";
import { getBase58Decoder, getBase64Encoder, type Address } from "@solana/kit";
import { PYTH_RECEIVER_ID, type Cake, type SolanaRpc } from "@brot/sdk/read";

import { landSteps } from "./cake-land";
import { bit, BASELINE, feedHex, isPriceSource, MEASURE } from "./cake-rules";
import type { LandingContext } from "./landing";
import { closeEncodedVaaIx, reclaimRentIx, WORMHOLE_ID } from "./pyth-post";

export type Posted = {
  address: Address;
  feed: string;
  publishTime: bigint;
  prevPublishTime: bigint;
  postedSlot: bigint;
};
/** A proof a Cake needs: the first update of `feed` at or after `at`. */
export type Need = { feed: string; at: bigint };

/** A posted account is reclaimed only once this many slots old (about 6 minutes): a record may still be landing. */
export const RECLAIM_MIN_SLOTS = 1_500n;

/** What a `PriceUpdateV2`'s bytes prove, if fully verified (134 bytes, the verification level at byte 40). */
export function parsePosted(address: Address, data: Uint8Array): Posted | null {
  if (data.length !== 134 || data[40] !== 1) return null;
  const view = new DataView(data.buffer, data.byteOffset);
  return {
    address,
    feed: feedHex(data.subarray(41, 73)),
    publishTime: view.getBigInt64(93, true),
    prevPublishTime: view.getBigInt64(101, true),
    postedSlot: view.getBigUint64(125, true),
  };
}

type Listed = { pubkey: Address; account: { data: [string, string] } }[];
const listOf = (answer: unknown) => (Array.isArray(answer) ? answer : (answer as { value: unknown[] }).value) as Listed;

/** The receiver's accounts whose write authority is `writer` (134 bytes; the authority at byte 8). */
export async function listPosted(rpc: SolanaRpc, writer: Address): Promise<Posted[]> {
  const answer = await rpc
    .getProgramAccounts(PYTH_RECEIVER_ID, {
      encoding: "base64",
      commitment: "confirmed",
      filters: [{ dataSize: 134n }, { memcmp: { offset: 8n, bytes: writer as never, encoding: "base58" } }],
    })
    .send();
  return listOf(answer).flatMap(({ pubkey, account }) => {
    const posted = parsePosted(pubkey, new Uint8Array(getBase64Encoder().encode(account.data[0])));
    return posted ? [posted] : [];
  });
}

/** K8's rule: `p` proves the first update of its feed at or after `n.at`. */
export const proves = (p: Posted, n: Need) => p.feed === n.feed && p.prevPublishTime < n.at && n.at <= p.publishTime;

/** The proofs a Cake's price records need, in subject order, each baseline before its measure (recorded or not). */
export function needsOf(cake: Cake, recordedOnly = false): Need[] {
  const out: Need[] = [];
  for (const [i, s] of cake.subjects.slice(0, cake.subjectCount).entries()) {
    if (!isPriceSource(s.source)) continue;
    for (const what of [BASELINE, MEASURE] as const) {
      if (recordedOnly && Math.floor(cake.recorded / bit(i, what)) % 2 === 0) continue;
      out.push({ feed: feedHex(s.feedId), at: what === BASELINE ? cake.content.opensAt : cake.content.deadlineAt });
    }
  }
  return out;
}

/** The posted accounts no needed proof holds and old enough to reclaim. */
export function reclaimable(posted: readonly Posted[], needed: readonly Need[], slot: bigint): Posted[] {
  return posted.filter((p) => p.postedSlot + RECLAIM_MIN_SLOTS <= slot && !needed.some((n) => proves(p, n)));
}

/** Reclaims `accounts`, eight `reclaim_rent` a transaction step [PROP]. */
export async function reclaim(deps: { landing: LandingContext }, accounts: readonly Posted[]) {
  const steps = [];
  for (let i = 0; i < accounts.length; i += 8)
    steps.push(accounts.slice(i, i + 8).map((p) => reclaimRentIx(deps.landing.payer, p.address)));
  return steps.length === 0 ? null : landSteps(deps.landing, "priceReclaim", "reclaim", steps);
}

/** Anchor's `EncodedVaa` discriminator, `sha256("account:EncodedVaa")[0..8]`, in base58 for a filter. */
const ENCODED_VAA = getBase58Decoder().decode(
  createHash("sha256").update("account:EncodedVaa").digest().subarray(0, 8),
);

/**
 * Closes every encoded VAA whose write authority is the keeper (the discriminator, then the status byte and the
 * authority at byte 9); none is in flight while the scan runs (the runner's one run at a time). How many closed.
 */
export async function closeStrandedVaas(landing: LandingContext): Promise<number> {
  const answer = await landing.rpc
    .getProgramAccounts(WORMHOLE_ID, {
      encoding: "base64",
      dataSlice: { offset: 0, length: 0 },
      filters: [
        { memcmp: { offset: 0n, bytes: ENCODED_VAA as never, encoding: "base58" } },
        { memcmp: { offset: 9n, bytes: landing.payer.address as never, encoding: "base58" } },
      ],
    })
    .send();
  let closed = 0;
  for (const { pubkey } of listOf(answer)) {
    const landed = await landSteps(landing, "pythPost", `sweep:${pubkey}`, [
      [closeEncodedVaaIx(landing.payer, pubkey)],
    ]);
    if (landed.ok === true) closed++;
  }
  return closed;
}
