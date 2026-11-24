/**
 * Purpose: the Cake's three instructions the keeper sends (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1 and 5.1), built
 *          from the interface the program lists (`instructions/interface.rs`, the Shank IDL): `cake_record` (60) with
 *          its proofs or pools after the four slots, `cake_resolve` (61) with no radius, `cake_release` (54) with the
 *          Cake's stored payer; and kind 19's `resolve_campaign` and `reread_campaign` with the Cake as the metric
 *          account, the re-read carrying up to four price proofs after its six slots (section 7.8).
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake and kind 19)
 *
 * The SDK's transaction half has no Cake builder yet (lane qw's open item), so these are written here and held byte
 * for byte to the Codama client in tests/cake-ix.test.ts. `cake_record` and `cake_resolve` take the owner slot
 * writable and apart from the Cake, as the interface lists it; `at` is zero (this build takes no other).
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";
import { PROGRAM_ID, findEventAuthorityPda } from "@brot/sdk/read";
import { buildRereadCampaign, buildResolveCampaign } from "@brot/sdk/tx";

import type { What } from "./cake-rules";

const CAKE_RELEASE = 54;
const CAKE_RECORD = 60;
const CAKE_RESOLVE = 61;

let eventAuthority: Address | null = null;
async function eventSlots() {
  eventAuthority ??= (await findEventAuthorityPda())[0];
  return [
    { address: eventAuthority, role: AccountRole.READONLY },
    { address: PROGRAM_ID, role: AccountRole.READONLY },
  ];
}

const w = (address: Address) => ({ address, role: AccountRole.WRITABLE });
const r = (address: Address) => ({ address, role: AccountRole.READONLY });

/** `cake_record`: `what` for the subjects named in `mask`, one proof (a price) or pool per named subject, in order. */
export async function cakeRecordIx(
  cake: Address,
  owner: Address,
  what: What,
  mask: number,
  proofs: readonly Address[],
): Promise<Instruction> {
  const data = new Uint8Array(12);
  const view = new DataView(data.buffer);
  data[0] = CAKE_RECORD;
  data[1] = what;
  view.setUint16(2, mask, true);
  view.setBigInt64(4, 0n, true);
  return {
    programAddress: PROGRAM_ID,
    accounts: [w(cake), w(owner), ...(await eventSlots()), ...proofs.map(r)],
    data,
  };
}

/** `cake_resolve`: a two-answer Cake claims no radius. */
export async function cakeResolveIx(cake: Address, owner: Address): Promise<Instruction> {
  const data = new Uint8Array(17);
  data[0] = CAKE_RESOLVE;
  return { programAddress: PROGRAM_ID, accounts: [w(cake), w(owner), ...(await eventSlots())], data };
}

/** `cake_release`: the rent to the Cake's stored payer. */
export async function cakeReleaseIx(cake: Address, owner: Address, payer: Address): Promise<Instruction> {
  return {
    programAddress: PROGRAM_ID,
    accounts: [w(cake), r(owner), w(payer), ...(await eventSlots())],
    data: Uint8Array.of(CAKE_RELEASE),
  };
}

/** Kind 19's resolution: `cake_resolve`, then the campaign's `resolve_campaign` reading the Cake it just resolved. */
export async function cakeResolutionIxs(cake: Address, campaign: Address): Promise<Instruction[]> {
  return [await cakeResolveIx(cake, campaign), buildResolveCampaign({ campaign, metricAccount: cake })];
}

/** Stage 1 of a kind 19 contest: the first proof in the proof slot, the rest after the six slots (at most four). */
export async function cakeRereadIx(campaign: Address, cake: Address, proofs: readonly Address[]): Promise<Instruction> {
  const [first, ...rest] = proofs;
  const ix = await buildRereadCampaign({ campaign, metricAccount: cake, ...(first ? { proofAccount: first } : {}) });
  return { ...ix, accounts: [...(ix.accounts ?? []), ...rest.map(r)] };
}
