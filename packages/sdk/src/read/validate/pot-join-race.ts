/**
 * Purpose: what a pot join reads for Sprint 51's formats (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4 and 6.8 to 6.9), the SDK's mirror
 *          of programs/brot-markets/src/instructions/pots/join_race.rs: a race on Pyth prices passes one sponsored price account per
 *          subject after the listed slots and is refused while any subject's account is within K0's join buffer of its target; a race
 *          on percent targets takes no join until every baseline is recorded (`BaselineNotRecorded`: until then its targets are not
 *          prices, so the buffer cannot be checked); F9 locks at its Clock target by the Clock alone (`PotLocked`). Each refusal with
 *          its own error and in the program's order: the baselines, then each subject's account in subject order: the feed's own
 *          sponsored account (`MetricAccountMismatch`), fresh and posted within the slot bound (`JoinPriceStale`), in the exponent the
 *          Cake recorded (`PriceExponentChanged`), clear of the buffer around its target in its direction (`JoinBufferRefused`). A
 *          subject that already touched is inside the buffer. Also `lateFrom`: the time from which a join counts as late (a race on
 *          prices: the touch's minute and the minute before, less `CLOCK_MARGIN`). The accounts expected are derived by the caller
 *          (`raceJoinAccounts`, an async derivation), so the check itself stays synchronous like the rest of `checkPotJoin`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import type { Cake } from "../../idl/generated/accounts";
import { Format, SubjectSource } from "../../idl/generated/types";
import { bytesToHex } from "../bytes";
import { hasBit, recordBit, usedSubjects } from "../cake";
import { checkFreshAndTight, postedWithin } from "../chain/price-rules";
import { readPriceUpdate } from "../chain/price-update";
import { Direction, PRICE_RULES } from "../constants";
import { refuse } from "../errors";
import { sponsoredPriceAddress } from "../pdas";
import { QUESTION_CONSTANTS } from "../questions-constants";
import type { FetchedAccount } from "../quote";
import { NotEnoughAccountKeys } from "./missing-accounts";
import { bufferRefusesAt } from "./pot-birth-new";

/** `join_race::price_race`: whether `cake` is a race on Pyth prices. */
export const isPriceRace = (cake: Pick<Cake, "format" | "subjects" | "subjectCount">): boolean =>
  cake.format === Format.Race && usedSubjects(cake)[0]?.source === SubjectSource.PythPrice;

/** The accounts a race's join passes after the listed slots, derived from its subjects' feeds; none for any other Cake. */
export async function raceJoinAccounts(cake: Pick<Cake, "format" | "subjects" | "subjectCount">): Promise<string[]> {
  if (!isPriceRace(cake)) return [];
  return Promise.all(usedSubjects(cake).map((s) => sponsoredPriceAddress(bytesToHex(Uint8Array.from(s.feedId)))));
}

/**
 * `join_race::target_price`: a subject's target as a price, rounded toward the side that refuses more: a percent target is the
 * baseline scaled by its bps.
 */
export function targetPrice(cake: Pick<Cake, "content" | "subjects" | "records">, i: number, above: boolean): bigint {
  const target = BigInt(cake.content.targets[i] ?? 0n);
  const subject = cake.subjects[i];
  if (!subject) refuse("SubjectMismatch");
  if (subject.field !== 1) return target;
  const base = cake.records[i]?.baseline ?? 0n;
  const factor = above ? 10_000n + target : 10_000n - target;
  const scaled = base * factor;
  return (scaled + (above ? 9_999n : 0n)) / 10_000n;
}

/** `join_race::when_unlocked`: whether an F9 question on the Clock has reached its target, by the Clock alone. */
export function whenClockReached(cake: Cake, time: { slot: bigint; epoch: bigint }): boolean {
  const first = usedSubjects(cake)[0];
  if (cake.format !== Format.When || first?.source !== SubjectSource.Clock) return false;
  return first.field === 1 ? time.epoch >= cake.content.epochStart : time.slot >= cake.content.threshold;
}

/** `clock_unlocked`: whether an F5 (ranges) question on the Clock has reached the end of the epoch it measures. */
export function rangesClockReached(cake: Cake, epoch: bigint): boolean {
  return (
    cake.format === Format.Ranges &&
    usedSubjects(cake)[0]?.source === SubjectSource.Clock &&
    epoch >= cake.content.epochEnd
  );
}

/** The one rule of a Clock question's lock, for the SDK's join check and the page: F5's epoch end for ranges, F9's own target for when. */
export const clockLockReached = (cake: Cake, time: { slot: bigint; epoch: bigint }): boolean =>
  rangesClockReached(cake, time.epoch) || whenClockReached(cake, time);

/** `join_race::when_unlocked`: F9 on the Clock locks when the Clock reaches its target (`PotLocked`). */
export function checkWhenUnlocked(cake: Cake, time: { slot: bigint; epoch: bigint }): void {
  if (whenClockReached(cake, time)) refuse("PotLocked");
}

/**
 * `join_race::check`: a race's join rules (module documentation); any other Cake passes. `live` are the accounts the join passes
 * and `expected` the sponsored accounts of the subjects' feeds, in subject order (`raceJoinAccounts`).
 */
export function checkRaceJoin(
  cake: Cake,
  live: readonly (FetchedAccount | null)[],
  expected: readonly string[],
  time: { slot: bigint; unixTimestamp: bigint },
  maxAge: number,
): void {
  if (!isPriceRace(cake)) return;
  const subjects = usedSubjects(cake);
  if (subjects[0]!.field === 1)
    // One loop, as `join_race.rs`: subject 0's baseline at or below zero is refused before subject 1's missing one (Sprint 52).
    for (let i = 0; i < subjects.length; i++) {
      if (!hasBit(cake.recorded, recordBit(i, "baseline"))) refuse("BaselineNotRecorded");
      if ((cake.records[i]?.baseline ?? 0n) <= 0n) refuse("PriceNonPositive");
    }
  for (const [i, subject] of subjects.entries()) {
    const account = live[i];
    // Not passed at all: the program's `NotEnoughAccountKeys` (`join_race::split`); a wrong account, or one not on chain:
    // `MetricAccountMismatch`.
    if (account === undefined) throw new NotEnoughAccountKeys();
    if (account === null || account.address !== expected[i]) refuse("MetricAccountMismatch");
    const reading = readPriceUpdate(account.owner, account.data, Uint8Array.from(subject.feedId));
    if (reading.exponent !== (cake.records[i]?.exponent ?? 0)) refuse("PriceExponentChanged");
    const fresh =
      postedWithin(reading, time.slot, maxAge) &&
      checkFreshAndTight(reading, time.unixTimestamp, maxAge, PRICE_RULES.campaignMaxConfBps) === null;
    if (!fresh) refuse("JoinPriceStale");
    const direction = subject.direction === 0 ? Direction.Above : Direction.Below;
    if (bufferRefusesAt(reading, direction, targetPrice(cake, i, direction === Direction.Above)))
      refuse("JoinBufferRefused");
  }
}

/**
 * `join_race::late_from`: the time from which a join is late (`TallyRule::info_at`, section 3.4): the Cake's `info_at`, and for a
 * race on prices the touch's minute and the minute before, less `CLOCK_MARGIN`: the price may cross up to 60 s before the proven
 * minute, and the watcher sees it before the minute is recorded. Zero for no event.
 */
export function lateFrom(cake: Pick<Cake, "format" | "subjects" | "subjectCount" | "infoAt">): bigint {
  const at = cake.infoAt;
  if (at === 0n || !isPriceRace(cake)) return at;
  const from = at - (120n + BigInt(QUESTION_CONSTANTS.CLOCK_MARGIN_SECS));
  return from > 1n ? from : 1n;
}
