/**
 * Purpose: a kind 19 opening's preview, its Cake's half (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.2 and 5.3): the
 *          `cake_create` the same transaction sends first, checked in the program's order (./cake-create.ts), then the
 *          Cake it would write at `["cake", campaign]` (./cake-opening.ts `wouldBeCake`), handed to the opening's checks
 *          as its metric account, and the content hash the question key hashes (../cake-key.ts).
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
import type { Address } from "@solana/kit";

import { SubjectSource } from "../../idl/generated/types";
import type { GlobalConfig } from "../accounts";
import type { Cake } from "../../idl/generated/accounts";
import { cakeContentHash } from "../cake-key";
import { isCounterSource } from "../chain/counters";
import type { Cluster } from "../clusters";
import { campaignAddress } from "../pdas";
import { cakeAddress } from "../pdas-questions";
import { checkCakeCreate } from "./cake-create";
import { wouldBeCake } from "./cake-opening";
import type { OpenCampaignCheckInput } from "./open-types";

/** The content hash of a Cake as stored (`cake_opening.rs` reads it again from the Cake). */
export const storedContentHash = (cake: Cake): Uint8Array =>
  cakeContentHash(
    { format: cake.format, subjectCount: cake.subjectCount, answerCount: cake.answerCount },
    cake.content,
    cake.subjects.slice(0, cake.subjectCount).map((s) => ({ ...s, feedId: Uint8Array.from(s.feedId) })),
  );

/** The would-be Cake of a kind 19 opening (`metric`, its bytes as the program's account), and its content hash. */
export async function cakeOfOpening(input: OpenCampaignCheckInput, config: GlobalConfig, cluster: Cluster) {
  // An opening previewed alone (no `cake`): the Cake is the metric account given, read as the opening reads it.
  if (!input.cake) return null;
  const q = input.cake.question;
  const created = checkCakeCreate({
    question: q,
    config,
    chain: input.clock,
    cluster,
    pools: input.cake.pools,
    pace: input.cake.pace,
    operators: input.cake.operators,
    ledgerRules: input.cake.ledgerRules,
  });
  const campaign = await campaignAddress(input.args.id);
  const pool = created.source === SubjectSource.StakePoolYield || created.source === SubjectSource.StakePoolSize;
  const ledger = created.source === SubjectSource.Ledger;
  const would = wouldBeCake({
    owner: campaign,
    payer: input.signer as Address,
    slot: input.clock.slot,
    createdAt: input.clock.unixTimestamp,
    format: q.format,
    content: created.content,
    subjects: created.subjects,
    operators: input.cake.operators,
    // `flags_of`: a stake pool's or a counter's source carries the manipulable flag, by rule; an R3 question carries it and the ledger flag.
    manipulable: pool || isCounterSource(created.source) || ledger,
    ledger,
  });
  const counts = { format: q.format, subjectCount: q.subjects.length, answerCount: 2 };
  return {
    cake: would.cake,
    metric: { address: await cakeAddress(campaign), owner: would.owner, data: would.data },
    contentHash: cakeContentHash(counts, created.content, created.subjects),
  };
}
