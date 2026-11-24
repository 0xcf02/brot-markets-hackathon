/**
 * Purpose: which open campaigns are worth a `resolve_campaign` simulation this cycle, from the batched read and the
 *          SDK's mirror of the join lock (`outcomeKnowable`), so a cycle over many campaigns simulates only those the
 *          program may resolve. Past the deadline every campaign is simulated (a NO or a void can be recorded). Before
 *          it, a campaign is skipped only when the mirror reads its metric account and says the outcome is not yet
 *          knowable; an account the mirror cannot read is simulated, and the program decides.
 * Version: 0.3.0 (Sprint 47: kind 19 once its Cake is no longer open; 0.2.1, the fix round: P-1c's wait on kind 0
 *          only, its bound's end named; 0.2.0, Sprint 46: kinds 9 and 10 by the program's resolution rule; P-1c)
 * Sprint:  07 carry-over (Sprint 06 DoD: batched reads); 46 (lane qs); 47 (lane qs)
 *
 * Why a skip loses nothing: before the deadline only a YES can be recorded. For a price campaign the YES rule (the
 * whole confidence band across the target, `band_crosses_target`) is stricter than the lock's (the band reaching it,
 * `band_reaches_target`), and the keeper offers the same sponsored account the mirror read; the other kinds' YES is
 * the lock's own condition (supply at the target, locked liquidity at it, a completed curve, the measured epoch).
 *
 * Since Sprint 46: kinds 9 and 10 are simulated only once the program decides them (clock-rules.ts), whose moments
 * the Clock duties time between cycles (clock-duty.ts), never by the join lock, which closes kind 9 earlier; a kind 0
 * campaign on gold or an equity waits while resolving it now would void it `StaleFeed` (feed-wait.ts).
 */
import {
  CakeState,
  decodeCake,
  outcomeKnowable,
  type Campaign,
  type ChainTime,
  type Cluster,
  type FetchedAccount,
} from "@brot/sdk/read";

import { CAKE_KIND } from "./cake-rules";
import { decidable, isClockKind } from "./clock-rules";
import { feedWait } from "./feed-wait";

/** `feedWaitEnded`: P-1c's wait reached its bound at this read, so the cycle reports it (`feed_wait_ended`). */
export type Verdict = { simulate: boolean; why: string; feedWaitEnded?: true };

export function worthSimulating(
  campaign: Campaign,
  metric: FetchedAccount | null,
  chain: ChainTime,
  cluster: Cluster = "devnet",
): Verdict {
  if (isClockKind(campaign.kind))
    return decidable(campaign, chain)
      ? { simulate: true, why: "the Clock decides it" }
      : { simulate: false, why: "the Clock has reached neither its target nor the deadline" };
  if (campaign.kind === CAKE_KIND) return cakeVerdict(metric);
  const held = feedWait(campaign, metric, chain, cluster);
  if (held?.hold) return { simulate: false, why: held.why };
  if (held) return { simulate: true, why: "P-1c's wait reached its bound: the program decides", feedWaitEnded: true };
  if (chain.unixTimestamp >= campaign.deadlineAt) return { simulate: true, why: "past the deadline" };
  if (!metric) return { simulate: true, why: "metric account missing: the program decides" };
  try {
    return outcomeKnowable(campaign, metric, chain)
      ? { simulate: true, why: "the outcome is knowable" }
      : { simulate: false, why: "not knowable yet" };
  } catch (error) {
    return { simulate: true, why: `unread by the mirror (${error instanceof Error ? error.message : error})` };
  }
}

/** Kind 19: `resolve_campaign` reads only the Cake, which decides once it is no longer `Open` (cake-duty.ts sends
 *  `cake_resolve` with it); a Cake the keeper cannot read is simulated, and the program decides. */
function cakeVerdict(metric: FetchedAccount | null): Verdict {
  if (!metric) return { simulate: true, why: "Cake missing: the program decides" };
  try {
    return decodeCake(metric).state === CakeState.Open
      ? { simulate: false, why: "the Cake is open: its duty resolves it" }
      : { simulate: true, why: "the Cake is resolved" };
  } catch (error) {
    return { simulate: true, why: `the Cake unread (${error instanceof Error ? error.message : error})` };
  }
}
