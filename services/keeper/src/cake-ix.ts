/**
 * Purpose: the Cake's instructions the keeper sends (QUESTION-FORMATS-SPEC 1.0.4 sections 4.1, 5.1 and 7.8), built by
 *          the SDK's builders (`buildCakeRecord`, `buildCakeResolve`, `buildCakeRelease`, `buildResolveCampaign`,
 *          `buildRereadCampaign` with kind 19's extra proofs): `cake_record` (60) with its proofs or pools after the
 *          four slots, `cake_resolve` (61) with no radius, `cake_release` (54) with the Cake's stored payer; and kind
 *          19's `resolve_campaign` and `reread_campaign` with the Cake as the metric account, the re-read carrying up
 *          to four extra price proofs after its six slots (section 7.8).
 * Version: 0.2.1 (Sprint 48's fix round: `what` mapped exhaustively; 0.2.0, Sprint 48: the SDK's builders; 0.1.0)
 * Sprint:  47 (lane qs: the Cake and kind 19); 48 (lane qs)
 *
 * The keeper's duties keep naming a Cake by its address and its owner, a record by `what` (0 the baseline, 1 the
 * measure) and its subjects by a u16 mask; this file turns them into the SDK's words. The SDK derives the Cake from
 * its owner (`["cake", owner]`, `state/cake.rs`'s `load`), so a Cake that is not at that address is refused here, as
 * the program would refuse it. tests/sdk/cake-keeper-bytes.test.ts (lane qw) holds these to the SDK's builders byte
 * for byte, and tests/cake-ix.test.ts to the Codama client.
 */
import type { Address, Instruction } from "@solana/kit";
import {
  buildCakeRecord,
  buildCakeRelease,
  buildCakeResolve,
  buildRereadCampaign,
  buildResolveCampaign,
  CAKE_MAX_SUBJECTS,
  type CakeRecordWhat,
} from "@brot/sdk/tx";

import type { What } from "./cake-rules";

/** A record's `what` in the SDK's words; any other value throws, never sent as a measure (diff audit I2). */
function whatWord(what: What): CakeRecordWhat {
  switch (what) {
    case 0:
      return "baseline";
    case 1:
      return "measure";
    default:
      throw new RangeError(`a record's what is 0 or 1, not ${String(what satisfies never)}`);
  }
}

/** The subjects a u16 mask names, in ascending order. */
export const subjectsOf = (mask: number): number[] =>
  Array.from({ length: CAKE_MAX_SUBJECTS }, (_, i) => i).filter((i) => ((mask >>> i) & 1) === 1);

/** The built instruction, once its first account is the Cake the caller named. */
function onCake(ix: Instruction, cake: Address, owner: Address): Instruction {
  const at = ix.accounts?.[0]?.address;
  if (at !== cake) throw new Error(`the Cake ${cake} is not owner ${owner}'s Cake (${at ?? "none"})`);
  return ix;
}

/** `cake_record`: `what` for the subjects named in `mask`, one proof (a price) or pool per named subject, in order. */
export async function cakeRecordIx(
  cake: Address,
  owner: Address,
  what: What,
  mask: number,
  proofs: readonly Address[],
): Promise<Instruction> {
  const subjects = subjectsOf(mask);
  const ix = await buildCakeRecord({ owner, what: whatWord(what), subjects, accounts: proofs });
  return onCake(ix, cake, owner);
}

/** `cake_resolve`: a two-answer Cake claims no radius. */
export async function cakeResolveIx(cake: Address, owner: Address): Promise<Instruction> {
  return onCake(await buildCakeResolve({ owner }), cake, owner);
}

/** `cake_release`: the rent to the Cake's stored payer. */
export async function cakeReleaseIx(cake: Address, owner: Address, payer: Address): Promise<Instruction> {
  return onCake(await buildCakeRelease({ owner, payer }), cake, owner);
}

/** Kind 19's resolution: `cake_resolve`, then the campaign's `resolve_campaign` reading the Cake it just resolved. */
export async function cakeResolutionIxs(cake: Address, campaign: Address): Promise<Instruction[]> {
  return [await cakeResolveIx(cake, campaign), buildResolveCampaign({ campaign, metricAccount: cake })];
}

/** Stage 1 of a kind 19 contest: the first proof in the proof slot, the rest after the six slots (at most four). */
export async function cakeRereadIx(campaign: Address, cake: Address, proofs: readonly Address[]): Promise<Instruction> {
  const [first, ...extraProofs] = proofs;
  return buildRereadCampaign({ campaign, metricAccount: cake, ...(first ? { proofAccount: first } : {}), extraProofs });
}
