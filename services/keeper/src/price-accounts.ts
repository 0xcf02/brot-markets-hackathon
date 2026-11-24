/**
 * Purpose: the price accounts the keeper posted for kind 19 Cakes (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4 and 7.8):
 *          found by one `getProgramAccounts` of the receiver filtered by their size and their write authority (the
 *          keeper), so a restart forgets none; kept while a campaign that is open, in review or contested still needs
 *          the proof one of them holds (stage 1 re-proves each price record with K8's unique proof), and reclaimed
 *          after (`reclaim_rent`: the rent back to the keeper) [PROP]; and, for a stage-1 re-read, the proofs of a
 *          Cake's price records in subject order, each posted again from Pyth's service when the keeper holds none.
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import { getBase64Encoder, type Address } from "@solana/kit";
import { PYTH_RECEIVER_ID, type Cake, type SolanaRpc } from "@brot/sdk/read";

import { landSteps } from "./cake-land";
import { bit, BASELINE, feedHex, isPriceSource, MEASURE } from "./cake-rules";
import type { PriceDeps } from "./cake-price";
import { TX_BYTES, wireSize } from "./landing";
import { guardianSetIndex } from "./pyth-hermes";
import { closeEncodedVaaIx, guardianSet, postUpdateIx, reclaimRentIx, vaaGroups, VAA_START } from "./pyth-post";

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

/** The receiver's accounts whose write authority is `writer` (134 bytes; the authority at byte 8). */
export async function listPosted(rpc: SolanaRpc, writer: Address): Promise<Posted[]> {
  const answer = await rpc
    .getProgramAccounts(PYTH_RECEIVER_ID, {
      encoding: "base64",
      commitment: "confirmed",
      filters: [{ dataSize: 134n }, { memcmp: { offset: 8n, bytes: writer as never, encoding: "base58" } }],
    })
    .send();
  const list = (Array.isArray(answer) ? answer : (answer as { value: unknown[] }).value) as {
    pubkey: Address;
    account: { data: [string, string] };
  }[];
  return list.flatMap(({ pubkey, account }) => {
    const data = new Uint8Array(getBase64Encoder().encode(account.data[0]));
    if (data[40] !== 1) return []; // not fully verified: never one of the keeper's
    const view = new DataView(data.buffer, data.byteOffset);
    return [
      {
        address: pubkey,
        feed: feedHex(data.subarray(41, 73)),
        publishTime: view.getBigInt64(93, true),
        prevPublishTime: view.getBigInt64(101, true),
        postedSlot: view.getBigUint64(125, true),
      },
    ];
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

/** Reclaims `accounts`, one `reclaim_rent` a transaction step, a few at a time [PROP: eight a step]. */
export async function reclaim(deps: Pick<PriceDeps, "landing">, accounts: readonly Posted[]) {
  const steps = [];
  for (let i = 0; i < accounts.length; i += 8)
    steps.push(accounts.slice(i, i + 8).map((p) => reclaimRentIx(deps.landing.payer, p.address)));
  return steps.length === 0 ? null : landSteps(deps.landing, "priceReclaim", "reclaim", steps);
}

/**
 * The proofs of a stage-1 re-read of `cake` (every recorded price record, in subject order): the keeper's posted
 * accounts where they hold them, the others posted again from Pyth's service, without a record. `null` when one cannot
 * be had (no key, Pyth's refusal, a step that did not land): the contest then reaches stage 2 by the program's rule.
 */
export async function rereadProofs(
  deps: PriceDeps | null,
  rpc: SolanaRpc,
  writer: Address,
  cake: Cake,
): Promise<Address[] | null> {
  const needs = needsOf(cake, true);
  const posted = await listPosted(rpc, writer);
  const found = needs.map((n) => posted.find((p) => proves(p, n))?.address ?? null);
  for (const [i, n] of needs.entries()) {
    if (found[i]) continue;
    if (!deps) return null;
    const update = await deps.hermes.updateAt([n.feed], n.at);
    const u = update.updates.find((x) => feedHex(x.parsed.feedId) === n.feed);
    if (!u) return null;
    const payer = deps.landing.payer;
    const vaa = await deps.newSigner();
    const fits = (ixs: Parameters<typeof wireSize>[1]) => wireSize(payer, ixs) <= TX_BYTES;
    const lamports = await deps.rent(VAA_START + update.vaa.length);
    const steps = await vaaGroups(
      payer,
      vaa,
      update.vaa,
      lamports,
      await guardianSet(guardianSetIndex(update.vaa)),
      fits,
    );
    const account = await deps.newSigner();
    steps.push([
      await postUpdateIx(payer, vaa.address, u, account, deps.treasuryId()),
      closeEncodedVaaIx(payer, vaa.address),
    ]);
    const landed = await landSteps(deps.landing, "pythPost", `reread:${n.feed}:${n.at}`, steps);
    if (landed.ok !== true) return null;
    found[i] = account.address;
  }
  return found as Address[];
}
