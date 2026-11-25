/**
 * Purpose: what an F5 opening reads at its birth (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.0 and 6.5; Sprint 50), the
 *          SDK's mirror of programs/brot-markets/src/instructions/pots/opening_level.rs: a ranges question on a Pyth price has no
 *          baseline, so the opening passes the feed's own sponsored price account (the live account), checked as K8's opening
 *          checks it (`MetricAccountMismatch`, the reader's layout errors, `PriceStale`, `PriceNonPositive`,
 *          `PriceConfidenceTooWide`), and every bound must lie within the tenfold of the live price, else a range beyond it is
 *          impossible (`AnswerImpossibleAtBirth`); a ranges question on the Clock (an epoch's average slot time) reads no
 *          account: its epoch E is the next one (`WindowOutOfRange`), its deadline falls after E starts and no later than
 *          E + 2's start at the pace measured now (`WindowOutOfRange`) and every bound lies in (200, 1,000] ms
 *          (`AnswerImpossibleAtBirth`). tests/sdk/contract-pot-level.test.ts pins both bodies to the Rust source.
 * Version: 0.1.0
 * Sprint:  50 (lane qw: F5 in the SDK)
 */
import type { GlobalConfig } from "../accounts";
import { checkFreshAndTight, postedWithin } from "../chain/price-rules";
import { PRICE_RULES } from "../constants";
import { readPriceUpdate } from "../chain/price-update";
import { bytesToHex } from "../bytes";
import { refuse } from "../errors";
import { sponsoredPriceAddress } from "../pdas";
import type { PotAsk } from "../pot-ask";
import type { FetchedAccount } from "../quote";
import type { ChainTime } from "../rpc";
import type { CakeContentArgs } from "../../idl/generated/types";
import { CAKE_LIMITS, marketOpen, RECORDABLE_FEEDS_DEVNET, type EpochPace } from "./cake-create";
import { feedsOf } from "../feeds";
import { potStoredSubjects } from "../pot-key";
import type { clusterFromName } from "../clusters";
import { SubjectSource } from "../../idl/generated/types";
import type { StoredSubject } from "../cake-key";

/** The bounds an opening names: the first `answers - 1` values (`ranges_ok` has checked the rest is zero). */
export const boundsOf = (ask: PotAsk): bigint[] => (ask.values ?? []).slice(0, Math.max(0, ask.answerCount - 1));

/**
 * Each price subject is listed, recordable on devnet and in its market's hours at both moments; a subject that is not a price
 * (the Clock's, F5) names no feed and is skipped.
 */
export function checkPriceSubjects(
  ask: PotAsk,
  cluster: ReturnType<typeof clusterFromName>,
  opens: bigint,
  deadline: bigint,
): void {
  for (const s of ask.subjects.filter((x) => x.source === SubjectSource.PythPrice)) {
    const index = s.feedIndex ?? 0;
    if (index >= feedsOf(cluster).length) refuse("FeedNotOnList");
    if (cluster === "devnet" && !RECORDABLE_FEEDS_DEVNET.includes(index)) refuse("FeedNotOnList");
    marketOpen(cluster, bytesToHex(potStoredSubjects({ ...ask, subjects: [s] }, cluster)[0]!.feedId), opens, deadline);
  }
}

/** `check_reachable` as `opening_level::reachable` takes it: above zero, within tenfold of the price each way. */
const reachable = (price: bigint, bound: bigint) => {
  const ratio = PRICE_RULES.targetMaxRatio;
  return !(bound <= 0n || bound > price * ratio || bound * ratio < price);
};

/**
 * `opening_level::at_birth`: the live account is the feed's own (`MetricAccountMismatch`), read as a fully verified update
 * of that feed, posted within the campaign's age and fresh and tight, then every bound reachable. Returns the exponent the
 * Cake's record will hold (every later measure must match it).
 */
export async function checkLevelBirth(i: {
  ask: PotAsk;
  subjects: readonly StoredSubject[];
  live: FetchedAccount | null;
  config: GlobalConfig;
  chain: ChainTime;
}): Promise<number> {
  const feed = i.subjects[0]!.feedId;
  const live = i.live;
  if (live === null || live.address !== (await sponsoredPriceAddress(bytesToHex(feed))))
    refuse("MetricAccountMismatch");
  const reading = readPriceUpdate(live.owner, live.data, feed);
  const maxAge = i.config.params.campaignMaxAge;
  if (!postedWithin(reading, i.chain.slot, maxAge)) refuse("PriceStale");
  const refusal = checkFreshAndTight(reading, i.chain.unixTimestamp, maxAge, PRICE_RULES.campaignMaxConfBps);
  if (refusal === "Stale") refuse("PriceStale");
  if (refusal === "NonPositive") refuse("PriceNonPositive");
  if (refusal === "ConfidenceTooWide") refuse("PriceConfidenceTooWide");
  if (!boundsOf(i.ask).every((b) => reachable(reading.price, b))) refuse("AnswerImpossibleAtBirth");
  return reading.exponent;
}

/**
 * `opening_level::clock_at_birth`: E is the next epoch, the deadline after E starts and no later than E + 2's start at the
 * pace measured now, every bound in (200, 1,000] ms. Needs the pace (the Clock sysvar's epoch start and the schedule).
 */
export function checkClockBirth(i: {
  ask: PotAsk;
  content: CakeContentArgs;
  chain: ChainTime;
  pace: EpochPace | null;
  projected: (epoch: bigint, chain: ChainTime, pace: EpochPace) => bigint;
}): void {
  const start = BigInt(i.content.epochStart);
  if (i.chain.epoch + 1n !== start) refuse("WindowOutOfRange");
  if (i.pace === null) refuse("WindowOutOfRange");
  const deadline = BigInt(i.content.deadlineAt);
  const after = deadline > i.projected(start, i.chain, i.pace);
  const before = deadline <= i.projected(start + 2n, i.chain, i.pace);
  if (!(after && before)) refuse("WindowOutOfRange");
  const within = boundsOf(i.ask).every((b) => b > CAKE_LIMITS.clockMinSlotMs && b <= CAKE_LIMITS.clockMaxSlotMs);
  if (!within) refuse("AnswerImpossibleAtBirth");
}
