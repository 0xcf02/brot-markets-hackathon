/**
 * Purpose: whether a kind 19 opening prepared now still lands as prepared (red team M3). The wallet signs and sends
 *          after the preparation, and the program checks at execution: a price question's key moves at each 300 s
 *          boundary (its content hash holds the opening on the question grid), a pool question's E0 must be the
 *          current epoch + 1, and the window minimums count from the opening's minute. So the preparation runs
 *          `cake_create`'s checks again at a later chain time, and refuses with "try again in a minute" when the
 *          content hash moves or a check that passed now would refuse then.
 * Version: 0.1.0
 * Sprint:  47 (lane qw, the fix round)
 *
 * The margin is 60 s (`CAKE_LANDING_MARGIN_SECS`): a prepared opening is good for at least a minute. The later chain
 * time is the margin at the fastest pace the program assumes (`CLOCK_MIN_SLOT_MS`, 200 ms: 300 slots), its epoch the
 * next one when that slot reaches the next epoch's first slot. A refusal at the later time is never a reason to build
 * for it: the preparation stops, and the next attempt prepares on the far side of the boundary.
 */
import type { Address } from "@solana/kit";

import { bytesToHex } from "../read/bytes";
import type { ChainTime } from "../read/rpc";
import type { OpenCampaignCheck } from "../read/validate/open-campaign";
import { firstSlotOfEpoch } from "../read/chain/epoch";
import { cakeContentHash, expandedContent, storedSubjects, type CakeQuestion } from "../read/cake-key";
import { CAKE_LIMITS, checkCakeCreate, type CakeCreateCheckInput } from "../read/validate/cake-create";
import type { PreparedOpening } from "./prepare-open-types";

/** A kind 19 preparation: an opening's, or `timing` when it could land past its question's time (red team M3). */
export type PreparedCakeOpening = (
  | PreparedOpening
  | {
      ok: false;
      stage: "timing";
      id: bigint;
      check: Extract<OpenCampaignCheck, { ok: true }>;
      /** `CAKE_TRY_AGAIN`: prepare again in a minute. */
      retry: string;
    }
) & { cake?: Address };

/** How long a prepared kind 19 opening must stay good, in seconds. */
export const CAKE_LANDING_MARGIN_SECS = 60n;

/** The one-line answer a preparation gives when the opening could land past a boundary. */
export const CAKE_TRY_AGAIN = "try again in a minute: this opening could land after its question's time moves on";

/** The chain time `CAKE_LANDING_MARGIN_SECS` later, at the fastest slot pace the program assumes. */
export function laterChain(chain: ChainTime, pace: CakeCreateCheckInput["pace"]): ChainTime {
  const slot = chain.slot + (CAKE_LANDING_MARGIN_SECS * 1_000n) / CAKE_LIMITS.clockMinSlotMs;
  const turns = pace !== undefined && slot >= firstSlotOfEpoch(pace.epochSchedule, chain.epoch + 1n);
  const epoch = chain.epoch + (turns ? 1n : 0n);
  return { ...chain, unixTimestamp: chain.unixTimestamp + CAKE_LANDING_MARGIN_SECS, slot, epoch };
}

const hashAt = (q: CakeQuestion, now: bigint) => {
  const counts = { format: q.format, subjectCount: q.subjects.length, answerCount: q.answerCount ?? 2 };
  return bytesToHex(cakeContentHash(counts, expandedContent(q, now), storedSubjects(q, "devnet")));
};

/**
 * `null` when an opening whose checks passed at `input.chain` lands as prepared within the margin; otherwise
 * `CAKE_TRY_AGAIN`. Call it only after the checks passed now (a refusal now is the program's own, not a timing).
 */
export function cakeLandingProblem(input: CakeCreateCheckInput): string | null {
  const later = laterChain(input.chain, input.pace);
  if (hashAt(input.question, input.chain.unixTimestamp) !== hashAt(input.question, later.unixTimestamp))
    return CAKE_TRY_AGAIN;
  try {
    checkCakeCreate({ ...input, chain: later });
  } catch {
    return CAKE_TRY_AGAIN;
  }
  return null;
}
