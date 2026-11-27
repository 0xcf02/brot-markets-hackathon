/**
 * Purpose: the parts of a pot's public state that read the pot's progress and its contest (QUESTION-FORMATS-SPEC 1.0.5 sections
 *          5.2 and 7.8; Sprint 50): the tally's and the payments' progress, the fields a state reads (`PotClock`) and a contested
 *          pot's stage, deadline, lapse and whether it has lapsed at chain time. Split from ./pot-view.ts to keep both short.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import type { Pot } from "../idl/generated/accounts";
import { VoidReason } from "../idl/generated/types";
import { ContestStage } from "./constants";
import type { ChainTime } from "./rpc";

/** Where a pot is on its way to being paid (Sprint 50): the tally of its joins, the snapshot, each payment. */
export type PotProgress = {
  /** Joins read and closed by `pot_tally`, of all of them. */
  joinsTallied: number;
  joinCount: number;
  entriesSettled: number;
  entryCount: number;
  /** The marks the settlement writes (`fee_collected`, `prize_settled`, `creator_share_settled`; a mask for the prizes). */
  feeCollected: boolean;
  openingPrizeSettled: boolean;
  /** The share was paid (false while it is only reserved for `pot_close`, decision B). */
  creatorShareSettled: boolean;
  /** A creator's share its empty SOL wallet could not take is held in the vault; `pot_close` pays it to the payer. */
  creatorShareReserved: boolean;
  sponsorPrizesSettled: number;
};

export type PotClock = Pick<
  Pot,
  | "status"
  | "voidReason"
  | "finalAt"
  | "entriesCloseAt"
  | "reviewEndsAt"
  | "contestState"
  | "contestStageEndsAt"
  | "contestStage2Secs"
  | "settleMode"
  | "joinsTallied"
  | "joinCount"
  | "entriesSettled"
  | "entryCount"
  | "feeCollected"
  | "prizeSettled"
  | "creatorShareSettled"
  | "shareReserved"
  | "prizesSettled"
> &
  Partial<GuessClock>;

/**
 * Where a typed guess's radius is (Sprint 52, QUESTION-FORMATS-SPEC 1.0.6 section 6.7): `none` before a result, `counting` while the first pass runs,
 * `failed` once a complete pass missed (waiting for `pot_guess_recount`), `recounting` while a later pass runs, `confirmed` once the program
 * confirmed a radius (the entries within it are the winners). `backstopAt` is the ordinary 30-day backstop of `pot_finalize`, counted from the
 * question's final moment, for an unconfirmed radius (the pot then settles whole, `MissedWindow`); `null` while the question is not final, once
 * the radius is confirmed, and on a voided pot (which has no radius at all).
 */
export type PotGuessView = {
  phase: "none" | "counting" | "failed" | "recounting" | "confirmed";
  pass: number;
  entriesPassed: number;
  entryCount: number;
  /** The confirmed radius, or the one the running pass tries, in the question's own units; `null` before a result. */
  radius: bigint | null;
  confirmed: boolean;
  /** Whether the question is final: before that no pass can run, so a count is not under way (a pot in review shows the result only). */
  final: boolean;
  backstopAt: bigint | null;
};

export type GuessClock = Pick<
  Pot,
  "answerCount" | "guessState" | "guess" | "guessRadius" | "resolvedAt" | "entryCount"
>;

/**
 * A typed guess pot's radius view; `undefined` for any other pot (it has answers). `final` is whether the question is final (the review
 * window lapsed or an act ended it): no pass can start before, so a count shown earlier would be a count that cannot run
 * (`pot_tally` is `PotNotFinal`). The backstop is the ordinary one of `pot_finalize`, 30 days from the question's FINAL moment
 * (`final.backstopAt`, `null` while it is not final), never from the result; a void has no radius, no pass and no backstop.
 */
export function guessViewOf(
  pot: Partial<GuessClock> & { voidReason?: Pot["voidReason"] },
  final: { final: boolean; backstopAt: bigint | null },
): PotGuessView | undefined {
  if (pot.answerCount !== 0 || pot.guess === undefined || pot.guessState === undefined) return undefined;
  const voided = pot.voidReason !== undefined && pot.voidReason !== VoidReason.None;
  const state = voided ? 0 : pot.guessState;
  const phase =
    state === 1
      ? pot.guess.pass > 1
        ? "recounting"
        : "counting"
      : state === 2
        ? "failed"
        : state === 3
          ? "confirmed"
          : "none";
  const confirmed = state === 3;
  const running = state === 1 || state === 2;
  return {
    phase,
    pass: pot.guess.pass,
    entriesPassed: pot.guess.entriesPassed,
    entryCount: pot.entryCount ?? 0,
    radius: confirmed ? pot.guess.radiusConfirmed : running ? (pot.guessRadius ?? null) : null,
    confirmed,
    final: final.final,
    backstopAt: running && final.final ? final.backstopAt : null,
  };
}

export const progressOf = (pot: PotClock): PotProgress => ({
  joinsTallied: pot.joinsTallied,
  joinCount: pot.joinCount,
  entriesSettled: pot.entriesSettled,
  entryCount: pot.entryCount,
  feeCollected: pot.feeCollected !== 0,
  openingPrizeSettled: pot.prizeSettled !== 0,
  creatorShareSettled: pot.creatorShareSettled !== 0 && pot.shareReserved === 0n,
  creatorShareReserved: pot.shareReserved !== 0n,
  sponsorPrizesSettled: pot.prizesSettled,
});

/** A contested pot's stage, its deadline, when it lapses and whether it has at chain time `chain`. */
export function contestOf(pot: PotClock, chain: ChainTime) {
  const { contestState: contestStage, contestStageEndsAt: contestEndsAt } = pot;
  const stage1 = contestStage === ContestStage.Stage1;
  const contestLapsesAt =
    contestStage === ContestStage.Stage2
      ? contestEndsAt
      : stage1
        ? contestEndsAt + BigInt(pot.contestStage2Secs)
        : null;
  return {
    contestStage,
    contestEndsAt,
    contestTimelockEndsAt: stage1 ? contestEndsAt : null,
    contestEscalable: stage1 && chain.unixTimestamp < contestEndsAt,
    contestLapsesAt,
    contestLapsed: contestLapsesAt !== null && chain.unixTimestamp >= contestLapsesAt,
  };
}
