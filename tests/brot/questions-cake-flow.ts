/**
 * Purpose: the steps of a kind 19 question in the LiteSVM tests (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.1 and
 *          5.2): `cake_create` and the opening in one transaction by any of the three paths, in SOL or USDC, the marker
 *          from the kit's own key; `cake_record` with its proofs or pools, `cake_resolve`, `cake_release`; and a price
 *          proof written at any address, as anyone can post one through the receiver.
 * Version: 0.1.1 (Sprint 47's fix round: an opening on another ask's Cake, a target)
 * Sprint:  47 (the Cake and kind 19)
 */
import { generateKeyPairSigner, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import { buildHouseOpenCampaign, buildOpenCampaign, buildOpenWithCredit } from "@brot/sdk/tx";

import { newId } from "./flows";
import * as I from "./instructions";
import { data, eventSlots, ix, ro, rw } from "./instructions";
import { encode } from "./layouts";
import { version } from "./p1-support";
import * as P from "./program";
import { cakeCreateIx, cakeKeyOf, CAKE_KIND, type CakeAsk } from "./questions-cake-kit";
import { CAKE_RECORD_ARGS, CAKE_RESOLVE_ARGS } from "./structs-questions-args";
import { now, send, setPriceAccount, type World } from "./setup";
import { USD, type UsdcWorld } from "./usdc-support";

export type Path = "paid" | "credit" | "house";

/** Who opens by `path`: the creator pays, the KOL's credit, the house opener. */
export const openerOf = (w: UsdcWorld, path: Path) =>
  path === "paid" ? w.creator : path === "credit" ? w.kol : w.opener;

/** Today's opening of a kind 19 campaign on `cake`, by `path`. */
async function openingIx(w: UsdcWorld, a: CakeAsk, id: bigint, cake: Address, path: Path, target = 0n) {
  const question = {
    id,
    kind: CAKE_KIND,
    direction: P.Direction.Above,
    feedId: new Uint8Array(32),
    target,
    deadlineAt: a.deadlineAt,
    epoch: 0n,
    expectedParamsVersion: await version(w),
    currency: a.usdc ? Currency.Usdc : Currency.Sol,
  };
  const usdc = a.usdc ? w.usdc : undefined;
  if (path === "paid") {
    const maxLamports = a.usdc ? 500n * USD : 10n * P.SOL;
    const args = { ...question, tier: P.Tier.Loaf, maxLamports };
    return buildOpenCampaign({ creator: w.creator, args, metricAccount: cake, usdc });
  }
  if (path === "credit") {
    return buildOpenWithCredit({ creator: w.kol, args: { ...question, tier: P.Tier.Loaf }, metricAccount: cake, usdc });
  }
  return buildHouseOpenCampaign({ opener: w.opener, args: question, metricAccount: cake, usdc });
}

/**
 * `cake_create` and the opening in one transaction (section 5.2), the marker from the kit's own kind 19 key. `o.payer`
 * signs the Cake instead of the opener (a stale or foreign Cake); `o.create` false sends the opening alone on a Cake
 * already there; `o.id` reuses a campaign id; `o.cake` creates the Cake from another ask than the opening's (its
 * currency or deadline), the marker the Cake's; `o.target` puts a target in the opening.
 */
export async function openCake(
  w: UsdcWorld,
  a: CakeAsk,
  path: Path = "paid",
  o: { payer?: TransactionSigner; create?: boolean; id?: bigint; cake?: CakeAsk; target?: bigint } = {},
) {
  const id = o.id ?? newId();
  const campaign = await P.campaignPda(id);
  const cake = await P.cakePda(campaign);
  const opener = openerOf(w, path);
  const marker = await P.questionPda(cakeKeyOf(o.cake ?? a, now(w.client)));
  const built = await openingIx(w, a, id, cake, path, o.target);
  const opening = I.withSlot(built, path === "credit" ? 5 : 4, { address: marker });
  const create = await cakeCreateIx(o.payer ?? opener, campaign, o.cake ?? a);
  const sent = await send(w, o.create === false ? [opening] : [create, opening]);
  return { sent, campaign, cake, marker, id };
}

/** `cake_record` (60): `what` 0 a baseline, 1 a measure; one proof or pool per subject named in `mask`. */
export function cakeRecordIx(cake: Address, owner: Address, what: number, mask: number, proofs: Address[], at = 0n) {
  const args = encode(CAKE_RECORD_ARGS, { what, subjects: mask, at });
  return ix([rw(cake), rw(owner), ...eventSlots(), ...proofs.map(ro)], data(60, args));
}

/** `cake_resolve` (61), with no radius. */
export const cakeResolveIx = (cake: Address, owner: Address, radius = 0n) =>
  ix([rw(cake), rw(owner), ...eventSlots()], data(61, encode(CAKE_RESOLVE_ARGS, { radius })));

/** `cake_release` (54): the rent to the Cake's payer. */
export const cakeReleaseIx = (cake: Address, owner: Address, payer: Address) =>
  ix([rw(cake), ro(owner), rw(payer), ...eventSlots()], data(54));

/** A Full price update of `fixture`'s feed at a new address: `price` published at `publishTime`, its previous
 * aggregate at `prev` (a second earlier by default), posted at the clock's slot. */
export async function postPrice(
  w: World,
  fixture: string,
  c: { price: bigint; publishTime: bigint; prev?: bigint; exponent?: number },
): Promise<Address> {
  const at = (await generateKeyPairSigner()).address;
  const slot = w.client.svm.getClock().slot;
  setPriceAccount(w.client, at, fixture, {
    price: c.price,
    conf: 1n,
    publishTime: c.publishTime,
    prevPublishTime: c.prev ?? c.publishTime - 1n,
    postedSlot: slot,
    ...(c.exponent === undefined ? {} : { exponent: c.exponent }),
  });
  return at;
}

/** K8's proof of each `(fixture, price)` at `t`: the first update, `gap` seconds after it (2 s by default). */
export const proofsAt = (w: World, t: bigint, prices: [string, bigint][], gap = 2n, exponent?: number) =>
  Promise.all(prices.map(([f, price]) => postPrice(w, f, { price, publishTime: t + gap, prev: t - 1n, exponent })));

/** The opening's minute, as the program writes `opens_at`. */
export const minuteOf = (t: bigint) => t - (((t % 60n) + 60n) % 60n);

/** The clock `slots` slots later (LiteSVM's clock moves only when a test moves it). */
export function laterSlot(w: World, slots = 1n) {
  const clock = w.client.svm.getClock();
  clock.slot += slots;
  w.client.svm.setClock(clock);
}

/** The clock `secs` seconds and a slot later, SOL/USD republished there (an opening and a join read it). */
export function later(w: World, secs: bigint) {
  const clock = w.client.svm.getClock();
  clock.slot += 1n;
  clock.unixTimestamp += secs;
  w.client.svm.setClock(clock);
  const fresh = { publishTime: clock.unixTimestamp - 5n, postedSlot: clock.slot };
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", fresh);
}
