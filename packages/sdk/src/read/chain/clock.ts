/**
 * Purpose: VC, the Clock, as kinds 9 and 10 read it at opening and at a join (QUESTION-FORMATS-SPEC 1.0.2 sections 3.2
 *          and 3.4): the two sysvars a Clock subject names, owner first, then their size; the cluster's epoch schedule
 *          (the EpochSchedule sysvar when it places the Clock's slot in the Clock's epoch, else the compiled 432,000-slot
 *          schedule, else `ClockScheduleUnknown`, FD 2026-11-23, D1); and the birth check and the join lock at both
 *          paces. Mirrors programs/brot-markets/src/readers/values/clock.rs (`sysvar_at`, `read_sysvar`),
 *          values/clock/schedule.rs (`COMPILED_SCHEDULE`, `places`, `cluster_schedule`) and values/clock/crossing.rs
 *          (`arrival`, `decided_by_pace`, `not_certain_at_birth`, `not_impossible_at_birth`); tests/sdk/contract-clock-
 *          stake.test.ts holds each to its pinned body. Devnet build only (the mainnet build has no kind 9 or 10).
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 *
 * The program reads the schedule with `sol_get_sysvar`, which Agave fills from the EpochSchedule sysvar's own account
 * (Sprint 46 lane qp's log), so a client reads that account (./../rpc.ts `readEpochSchedule`), never
 * `getEpochSchedule`, which answers 432,000 on devnet while the sysvar holds 8,192. Times compare in milliseconds.
 */
import { address } from "@solana/kit";

import { CLOCK_SYSVAR_ID, EPOCH_SCHEDULE_SYSVAR_ID } from "../constants";
import { isRefusal, refuse } from "../errors";
import { i128, U64_MAX } from "../math/integers";
import { QUESTION_CONSTANTS as Q } from "../questions-constants";
import { firstSlotOfEpoch, type EpochSchedule } from "./epoch";

/** The Sysvar program, owner of every sysvar account. */
export const SYSVAR_PROGRAM_ID = address("Sysvar1111111111111111111111111111111111111");
/** The Clock sysvar's 40 bytes and the EpochSchedule sysvar's 33. */
export const CLOCK_SYSVAR_LEN = 40;
export const EPOCH_SCHEDULE_LEN = 33;

/** What a Clock subject counts, by the sysvar it names: the Clock its slots, the EpochSchedule its epochs. */
export type ClockSysvar = "Clock" | "EpochSchedule";

/** The cluster's clock as the readers take it (`ChainTime`). */
export type ClockNow = { unixTimestamp: bigint; slot: bigint; epoch: bigint };

/** The sysvar at `at`, if it is one of the two (`sysvar_at`); no byte is read. */
export function sysvarAt(at: string): ClockSysvar | null {
  if (at === CLOCK_SYSVAR_ID) return "Clock";
  if (at === EPOCH_SCHEDULE_SYSVAR_ID) return "EpochSchedule";
  return null;
}

/** `read_sysvar`: owned by the Sysvar program (`ReaderWrongOwner`), then the Clock or the EpochSchedule at its size. */
export function readClockSysvar(account: { address: string; owner: string; data: Uint8Array }): ClockSysvar {
  if (account.owner !== SYSVAR_PROGRAM_ID) refuse("ReaderWrongOwner");
  const sysvar = sysvarAt(account.address);
  const size = sysvar === "Clock" ? CLOCK_SYSVAR_LEN : sysvar === "EpochSchedule" ? EPOCH_SCHEDULE_LEN : -1;
  if (account.data.length !== size || sysvar === null) refuse("ReaderBadLayout");
  return sysvar;
}

/** Devnet's schedule as its public RPC's `getEpochSchedule` answered on 2026-11-23 (`COMPILED_SCHEDULE`). */
export const COMPILED_EPOCH_SCHEDULE: EpochSchedule = Object.freeze({
  slotsPerEpoch: 432_000n,
  leaderScheduleSlotOffset: 432_000n,
  warmup: false,
  firstNormalEpoch: 0n,
  firstNormalSlot: 0n,
});

/** `first_slot`, or `null` where the program's arithmetic fails (a refusal); any other error is thrown. */
function firstSlotOrNull(schedule: EpochSchedule, epoch: bigint): bigint | null {
  try {
    return firstSlotOfEpoch(schedule, epoch);
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/** `places`: `schedule` puts the Clock's slot inside the Clock's epoch; a schedule that overflows there places nothing. */
export function placesClock(schedule: EpochSchedule, clock: ClockNow): boolean {
  if (clock.epoch >= U64_MAX) return false;
  const first = firstSlotOrNull(schedule, clock.epoch);
  const after = firstSlotOrNull(schedule, clock.epoch + 1n);
  return first !== null && after !== null && first <= clock.slot && clock.slot < after;
}

/** `cluster_schedule`: the sysvar's if it places the Clock, else the compiled one if that does, else refused. */
export function clusterSchedule(sysvar: EpochSchedule, clock: ClockNow): EpochSchedule {
  if (placesClock(sysvar, clock)) return sysvar;
  if (!placesClock(COMPILED_EPOCH_SCHEDULE, clock)) refuse("ClockScheduleUnknown");
  return COMPILED_EPOCH_SCHEDULE;
}

const MS = 1_000n;

/** When a slot `toGo` slots ahead of a read at `now` is reached at `paceMs` a slot, in milliseconds (`arrival`). */
const arrival = (now: bigint, toGo: bigint, paceMs: number) => i128(i128(toGo * BigInt(paceMs)) + i128(now * MS));

/** The join lock's pace rule (`decided_by_pace`): certain at the slowest pace, or impossible at the fastest. */
export function decidedByPace(now: bigint, toGo: bigint, deadline: bigint): boolean {
  const edge = i128(deadline * MS);
  return arrival(now, toGo, Q.CLOCK_MAX_SLOT_MS) <= edge || arrival(now, toGo, Q.CLOCK_MIN_SLOT_MS) > edge;
}

/** `not_certain_at_birth`: even at `CLOCK_MAX_SLOT_MS` the target is reached after the deadline. */
export function notCertainAtBirth(now: bigint, toGo: bigint, deadline: bigint): void {
  if (!(arrival(now, toGo, Q.CLOCK_MAX_SLOT_MS) > i128(deadline * MS))) refuse("AnswerCertainAtBirth");
}

/** `not_impossible_at_birth`: at `CLOCK_MIN_SLOT_MS` the target is reached by the deadline. */
export function notImpossibleAtBirth(now: bigint, toGo: bigint, deadline: bigint): void {
  if (!(arrival(now, toGo, Q.CLOCK_MIN_SLOT_MS) <= i128(deadline * MS))) refuse("AnswerImpossibleAtBirth");
}

/** What a kind 9 campaign counts to (`Target`): a slot, or an epoch's start. */
export type ClockTarget = { on: ClockSysvar; n: bigint };

/** `slots_to_go`: the slot at which `target` is crossed (an epoch's first slot on the cluster's schedule), less the
 * Clock's slot, zero once it is there. */
export function slotsToGo(target: ClockTarget, clock: ClockNow, sysvarSchedule: EpochSchedule): bigint {
  const crossing =
    target.on === "Clock" ? target.n : firstSlotOfEpoch(clusterSchedule(sysvarSchedule, clock), target.n);
  return crossing > clock.slot ? crossing - clock.slot : 0n;
}
