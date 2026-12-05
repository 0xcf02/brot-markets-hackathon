/**
 * Purpose: what an opening of Sprint 51's formats reads at its birth (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4 and 6.8 to 6.9),
 *          the SDK's mirror of programs/brot-markets/src/instructions/pots/opening_new.rs: a race on ABSOLUTE targets passes the
 *          sponsored price account of each subject, in subject order, checked as a level format's (its own account,
 *          `MetricAccountMismatch`; fresh by slot and time, positive and tight, `PriceStale`, `PriceNonPositive`,
 *          `PriceConfidenceTooWide`), a target the price is already within the join buffer of is decided at birth
 *          (`AnswerCertainAtBirth`) and one beyond the tenfold of the live price is impossible (`AnswerImpossibleAtBirth`); a race
 *          on percent targets has no price at birth. F9 on the Clock needs the target ahead and every period possible between
 *          the fastest and the slowest pace (`AnswerCertainAtBirth`, `AnswerImpossibleAtBirth`). Each subject's exponent the
 *          Cake records is returned. tests/sdk/pot-new-open-parity.test.ts runs each refusal on the binary.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { Format, SubjectSource } from "../../idl/generated/types";
import type { GlobalConfig } from "../accounts";
import { bytesToHex } from "../bytes";
import { checkFreshAndTight, minDistance, postedWithin } from "../chain/price-rules";
import { readPriceUpdate, type PriceReading } from "../chain/price-update";
import { firstSlotOfEpoch } from "../chain/epoch";
import { clusterSchedule } from "../chain/clock";
import { Direction, PRICE_RULES } from "../constants";
import { refuse } from "../errors";
import { i128 } from "../math/integers";
import { sponsoredPriceAddress } from "../pdas";
import type { PotAsk } from "../pot-ask";
import type { FetchedAccount } from "../quote";
import type { ChainTime } from "../rpc";
import { CAKE_LIMITS, type EpochPace } from "./cake-create";
import { NotEnoughAccountKeys } from "./missing-accounts";
import type { StoredSubject } from "../cake-key";

/** `join_rules::buffer_refuses`: the band's edge on the target's side is nearer than the buffer (row 3's margin). */
export function bufferRefusesAt(reading: PriceReading, direction: Direction, target: bigint): boolean {
  const margin = minDistance(reading.price, PRICE_RULES.joinBufferBps);
  const gap =
    direction === Direction.Above
      ? i128(target - i128(reading.price + reading.conf))
      : i128(i128(reading.price - reading.conf) - target);
  return gap < margin;
}

/** `check_reachable`: above zero and within the tenfold of the price each way. */
const reachable = (price: bigint, target: bigint) => {
  const ratio = PRICE_RULES.targetMaxRatio;
  return !(target <= 0n || target > price * ratio || target * ratio < price);
};

/** A race's targets as the opening expands them: the first `subjects` values. */
export const raceTargets = (ask: PotAsk): bigint[] => (ask.values ?? []).slice(0, ask.subjects.length);

/** Whether the question is a race on absolute prices (its subjects' `field` 0): the pair that reads a live account each. */
export const isAbsoluteRace = (ask: PotAsk): boolean =>
  ask.format === Format.Race &&
  ask.subjects.length > 0 &&
  ask.subjects[0]!.source === SubjectSource.PythPrice &&
  (ask.subjects[0]!.field ?? 0) === 0;

/**
 * `opening_new::levels`: each subject's live account is the feed's own, read and fresh and tight, its target not already
 * decided and reachable. Returns the exponent of each subject's price (the Cake's record holds it).
 */
export async function checkRaceBirth(i: {
  ask: PotAsk;
  subjects: readonly StoredSubject[];
  live: readonly (FetchedAccount | null)[];
  config: GlobalConfig;
  chain: ChainTime;
}): Promise<number[]> {
  const targets = raceTargets(i.ask);
  const exponents: number[] = [];
  for (const [n, subject] of i.subjects.entries()) {
    const account = i.live[n];
    // An account not passed at all is the program's `NotEnoughAccountKeys`; a wrong one (or one that is not on chain) is
    // `MetricAccountMismatch`.
    if (account === undefined) throw new NotEnoughAccountKeys();
    if (account === null || account.address !== (await sponsoredPriceAddress(bytesToHex(subject.feedId))))
      refuse("MetricAccountMismatch");
    const reading = readPriceUpdate(account.owner, account.data, subject.feedId);
    const maxAge = i.config.params.campaignMaxAge;
    if (!postedWithin(reading, i.chain.slot, maxAge)) refuse("PriceStale");
    const refusal = checkFreshAndTight(reading, i.chain.unixTimestamp, maxAge, PRICE_RULES.campaignMaxConfBps);
    if (refusal === "Stale") refuse("PriceStale");
    if (refusal === "NonPositive") refuse("PriceNonPositive");
    if (refusal === "ConfidenceTooWide") refuse("PriceConfidenceTooWide");
    const target = targets[n] ?? 0n;
    if (bufferRefusesAt(reading, subject.direction ?? Direction.Above, target)) refuse("AnswerCertainAtBirth");
    if (!reachable(reading.price, target)) refuse("AnswerImpossibleAtBirth");
    exponents.push(reading.exponent);
  }
  return exponents;
}

/**
 * `opening_new::crossing_paces`: the moment the Clock's target is crossed at the fastest and at the slowest pace a cluster keeps,
 * `[earliest, latest]` in Unix seconds. A slot target (`field` 0) is `threshold`; an epoch's (`field` 1) is that epoch's first slot,
 * which must lie ahead.
 */
export function crossingPaces(ask: PotAsk, chain: ChainTime, pace: EpochPace | null): [bigint, bigint] {
  const epoch = (ask.subjects[0]?.field ?? 0) === 1;
  const schedule = pace ? clusterSchedule(pace.epochSchedule, chain) : null;
  let target: bigint;
  if (!epoch) {
    target = (ask.values ?? [])[7] ?? 0n;
  } else {
    const e = ask.epochStart ?? 0n;
    if (e <= chain.epoch) refuse("AnswerCertainAtBirth");
    if (schedule === null) refuse("ClockScheduleUnknown");
    target = firstSlotOfEpoch(schedule!, e);
  }
  if (target <= chain.slot) refuse("AnswerCertainAtBirth");
  const ahead = target - chain.slot;
  const at = (ms: bigint) => chain.unixTimestamp + (ahead * ms) / 1_000n;
  return [at(CAKE_LIMITS.clockMinSlotMs), at(CAKE_LIMITS.clockMaxSlotMs)];
}

/**
 * `opening_new::clock_target`: the target lies ahead and every answer is possible between the fastest and the slowest pace
 * (`AnswerImpossibleAtBirth`). Answer `j` is the crossing at or past boundary `j - 1` and before boundary `j`, the boundaries
 * being the question's and then the deadline.
 */
export function checkWhenBirth(ask: PotAsk, chain: ChainTime, pace: EpochPace | null): void {
  const [fast, slow] = crossingPaces(ask, chain, pace);
  const answers = ask.answerCount;
  const bounds = ask.values ?? [];
  const edge = (j: number): bigint => (j < Math.max(answers - 2, 0) ? (bounds[j] ?? 0n) : ask.deadlineAt);
  const MIN = -(1n << 127n);
  const MAX = (1n << 127n) - 1n;
  let possible = true;
  for (let j = 0; j < answers; j++) {
    const least = j === 0 ? MIN : edge(j - 1);
    const before = j + 1 === answers ? MAX : edge(j);
    if (!(least <= slow && before > fast)) possible = false;
  }
  if (!possible) refuse("AnswerImpossibleAtBirth");
}

/**
 * `opening_clock::stamp_bounds`: F9 on a DBC stamp at birth: the first boundary lies after the opening's own Clock time (`time`, the
 * chain's, which is `Cake.created_at`; not the floored `opens_at`, up to 59 s earlier: Sprint 52, lane qp's differential L2), so that
 * answer 0 can happen (`AnswerImpossibleAtBirth`); the stamp's own time is read at a record.
 */
export function checkStampBounds(ask: PotAsk, time: bigint): void {
  const first = (ask.values ?? [])[0] ?? 0n;
  if (!(first > time)) refuse("AnswerImpossibleAtBirth");
}
