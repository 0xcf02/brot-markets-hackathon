/**
 * Purpose: the release of kind 19 Cakes nobody holds (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1 and 5.1, instruction
 *          54): every Cake of the program listed once (its size and tag), and released, its rent to its stored payer,
 *          when the program would release it: its campaign closed (`close_campaign`) or the address now holding
 *          another campaign, or never attached once its creation slot has passed (a front-runner's Cake, a client's
 *          `cake_create` sent alone). A Cake its campaign holds is never offered; the program decides the rest
 *          (`CakeReleaseTooSoon`). A pot's Cake closes with its pot, never here.
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import { address, type Address } from "@solana/kit";
import { PROGRAM_ID, accountFilters, decodeCake, type Cake, type SolanaRpc } from "@brot/sdk/read";

import { cakeReleaseIx } from "./cake-ix";
import { landSteps } from "./cake-land";
import { CAKE_KIND } from "./cake-rules";
import { bytesOf, type OpenCampaign } from "./campaigns";
import type { LandingContext } from "./landing";

/** A Cake's owner tag for a kind 19 campaign (`AccountTag::Campaign`). */
const OWNER_CAMPAIGN = 2;

export type CakeAt = { address: Address; cake: Cake };

/** Every Cake of the program, decoded; anything the loader would refuse is skipped. */
export async function listCakes(rpc: SolanaRpc): Promise<CakeAt[]> {
  const accounts = await rpc
    .getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters: [...accountFilters("cake" as never)] })
    .send();
  const found: CakeAt[] = [];
  for (const { pubkey, account } of accounts) {
    try {
      found.push({ address: pubkey, cake: decodeCake({ owner: account.owner, data: bytesOf(account.data) }) });
    } catch {
      continue;
    }
  }
  return found;
}

/** `cake_release`'s test (`held_by`): whether the program would release `at` now, from the listed campaigns. */
export function releasable(at: CakeAt, campaigns: ReadonlyMap<string, OpenCampaign>, slot: bigint): boolean {
  if (at.cake.ownerTag !== OWNER_CAMPAIGN) return false;
  const owner = campaigns.get(at.cake.owner);
  if (!owner) return slot > at.cake.createdSlot;
  const held =
    owner.campaign.kind === CAKE_KIND &&
    owner.campaign.metricAccount === at.address &&
    owner.campaign.opensAt === at.cake.createdAt;
  return !held;
}

/** Releases every releasable Cake, one transaction each; the names of the ones released. */
export async function releaseCakes(
  ctx: LandingContext,
  cakes: readonly CakeAt[],
  campaigns: readonly OpenCampaign[],
  slot: bigint,
): Promise<{ released: string[]; refused: { cake: string; why: string }[] }> {
  const byAddress = new Map(campaigns.map((c) => [String(c.address), c]));
  const out = { released: [] as string[], refused: [] as { cake: string; why: string }[] };
  for (const at of cakes.filter((c) => releasable(c, byAddress, slot))) {
    const ix = await cakeReleaseIx(at.address, address(at.cake.owner), address(at.cake.payer));
    const landed = await landSteps(ctx, "cakeRelease", `release:${at.address}`, [[ix]]);
    if (landed.ok === true) out.released.push(at.address);
    else if (landed.ok === false) out.refused.push({ cake: at.address, why: landed.refusal ?? landed.detail });
  }
  return out;
}
