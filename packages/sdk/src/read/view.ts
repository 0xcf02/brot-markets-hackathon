/**
 * Purpose: a campaign's public state (BR-05; TP 3.4.2): Open, Closed, In review, Paid or Void, computed
 *          by one function from what the program recorded and the CHAIN's time (the Clock sysvar, read
 *          with `readChainTime`), never the device's clock (A-7). Site, app and API all call it.
 * Version: 0.1.6 (Sprint 47: kind 19's Cake, `opts.cake`; 0.1.5, Sprint 46's fix round: the epoch kinds from
 *          `measuredByEpoch`, kind 10 with them; 0.1.4, Sprint 24: an unread stage 1 lapses the campaign's own
 *          `contest_stage2_secs` after its deadline)
 * Sprint:  05 (SDK); 14 (lane L14B); 24; 46; 47
 *
 * | Public state | In the program |
 * |---|---|
 * | Open | `Open`, entries allowed |
 * | Closed | `Open`, with chain time at or past `entries_close_at`, or the outcome knowable |
 * | In review | `InReview`; or `Contested`, payout paused |
 * | Paid | `Settling` or `Settled`, outcome `Yes` or `No` |
 * | Void | `Settling` or `Settled`, outcome `Void` |
 *
 * "Closed" has no transaction: it comes from the clock and the reader. The epoch kinds know it from the
 * clock alone; the other kinds need the metric account (`outcomeKnowable`, ./knowable.ts), passed in as
 * `outcomeKnowable` by a caller that read it; a kind 19 campaign's Cake, passed as `cake`, gives its lock itself: Closed
 * by `outcomeKnowable` once the Cake is no longer open, by `epochStarted` once a pool's measured epoch locks it
 * (./cake.ts, `locked`). A contest stays "In review" (TP 3.4.2): at stage 1 the reading
 * is run again (a matching re-read pays only after its 24 hours, during which a team key may send it to stage 2; a
 * stage 1 nobody re-reads lapses 48 hours after it), at stage 2 the admin confirms or voids before the deadline, and
 * from the lapse on the stored result stands and finalize may run: at most the review window and 72 hours after the
 * resolution (84 hours with the default schedule's 12-hour window).
 */
import { ContestStage, Outcome, ReaderKind, Status } from "./constants";
import type { Campaign } from "./accounts";
import type { Cake } from "../idl/generated/accounts";
import { cakeLocked } from "./cake";
import { CakeState } from "../idl/generated/types";
import { measuredByEpoch } from "./math/question";
import type { ChainTime } from "./rpc";

export type PublicState = "Open" | "Closed" | "InReview" | "Paid" | "Void";

export type PublicView = {
  state: PublicState;
  /** Why a campaign that is still `Open` in the program shows as Closed. */
  closedBecause: "entriesClosed" | "epochStarted" | "outcomeKnowable" | null;
  /** In review: a contest pauses the payout until it closes (Sprint 14). */
  contested: boolean;
  /**
   * In review: when the campaign's review window ends, and whether chain time has passed it (finalize may run then, unless
   * the campaign is contested: see `contestLapsed`).
   */
  reviewEndsAt: bigint | null;
  windowEnded: boolean;
  /** Contested: the stage (`Stage1`, the reading run again; `Stage2`, the admin's decision) and its deadline. */
  contestStage: ContestStage | null;
  contestEndsAt: bigint | null;
  /**
   * Contested at stage 1 (D2): when a matching re-read may pay (stage 1's deadline, 24 hours after the contest opened),
   * and whether a team key may still send the contest to stage 2 (until that deadline, by chain time).
   */
  contestTimelockEndsAt: bigint | null;
  contestEscalable: boolean;
  /**
   * Contested: from when the stored result stands and finalize may run with no decision (stage 2's deadline, or 48
   * hours after stage 1's when nobody re-read it: review fix F3), and whether chain time has reached it.
   */
  contestLapsesAt: bigint | null;
  contestLapsed: boolean;
  /** Paid or Void: payouts are still going out (`Settling`) or all are done (`Settled`). */
  settled: boolean;
  /** The chain time this view was computed at. */
  asOf: ChainTime;
};

/** The kinds read in a named epoch (`measured_by_epoch`): kinds 3, 4 and, since Sprint 46, 10, Closed once it starts. */
const epochKind = (kind: ReaderKind) => measuredByEpoch(kind);

/** A contested campaign's stage, its deadline, when it lapses and whether it has at chain time `chain`. */
function contestOf(campaign: Campaign, chain: ChainTime) {
  const { contestStage, contestEndsAt } = campaign;
  const contestLapsesAt =
    contestStage === ContestStage.Stage2
      ? contestEndsAt
      : contestStage === ContestStage.Stage1
        ? contestEndsAt + BigInt(campaign.contestStage2Secs)
        : null;
  const contestLapsed = contestLapsesAt !== null && chain.unixTimestamp >= contestLapsesAt;
  const stage1 = contestStage === ContestStage.Stage1;
  const contestTimelockEndsAt = stage1 ? contestEndsAt : null;
  const contestEscalable = stage1 && chain.unixTimestamp < contestEndsAt;
  return { contestStage, contestEndsAt, contestTimelockEndsAt, contestEscalable, contestLapsesAt, contestLapsed };
}

type CakeLock = Pick<Cake, "state" | "content" | "subjects" | "subjectCount">;

/** Sprint 47: why a kind 19 campaign's Cake closes its entries now, or `null` (and for any other kind). */
function cakeClosed(campaign: Campaign, chain: ChainTime, cake: CakeLock | undefined) {
  if (campaign.kind !== ReaderKind.CakeAnswer || cake === undefined || !cakeLocked(cake, chain.epoch)) return null;
  return cake.state === CakeState.Open ? ("epochStarted" as const) : ("outcomeKnowable" as const);
}

/** The public state of `campaign` at chain time `chain`. Throws on a status the program never writes. */
export function publicState(
  campaign: Campaign,
  chain: ChainTime,
  opts: { outcomeKnowable?: boolean; cake?: CakeLock } = {},
): PublicView {
  const base = {
    closedBecause: null,
    contested: false,
    reviewEndsAt: null,
    windowEnded: false,
    contestStage: null,
    contestEndsAt: null,
    contestTimelockEndsAt: null,
    contestEscalable: false,
    contestLapsesAt: null,
    contestLapsed: false,
    settled: false,
  };
  switch (campaign.status) {
    case Status.Open: {
      const closedBecause =
        chain.unixTimestamp >= campaign.entriesCloseAt
          ? "entriesClosed"
          : epochKind(campaign.kind) && chain.epoch >= campaign.epoch
            ? "epochStarted"
            : (cakeClosed(campaign, chain, opts.cake) ?? (opts.outcomeKnowable ? "outcomeKnowable" : null));
      return { ...base, state: closedBecause ? "Closed" : "Open", closedBecause, asOf: chain };
    }
    case Status.InReview:
    case Status.Contested: {
      const contested = campaign.status === Status.Contested;
      return {
        ...base,
        state: "InReview",
        contested,
        reviewEndsAt: campaign.reviewEndsAt,
        windowEnded: chain.unixTimestamp >= campaign.reviewEndsAt,
        ...(contested ? contestOf(campaign, chain) : {}),
        asOf: chain,
      };
    }
    case Status.Settling:
    case Status.Settled: {
      if (campaign.outcome === Outcome.Unresolved) throw new Error("a settling campaign without an outcome");
      const state = campaign.outcome === Outcome.Void ? "Void" : "Paid";
      return { ...base, state, settled: campaign.status === Status.Settled, asOf: chain };
    }
    default:
      throw new Error(`no campaign status ${campaign.status as number}`);
  }
}
