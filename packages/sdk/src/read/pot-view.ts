/**
 * Purpose: a pot's public state (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 5.2 and 7.8; BR-05 for a campaign): Open,
 *          Closed, In review, Paid or Void, computed by one function from what the program recorded in the `Pot` and
 *          the CHAIN's time (the Clock sysvar, `readChainTime`), never the device's clock (A-7), with the same words
 *          and the same contest rules as a campaign's (./view.ts): one review and one contest for the whole question.
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot in the SDK)
 *
 * | Public state | In the program |
 * |---|---|
 * | Open | `Open`, entries allowed |
 * | Closed | `Open`, with chain time at or past `entries_close_at`, or the pot locked by its Cake (section 3.4) |
 * | In review | `InReview` (put there by `cake_resolve`, with the window the pot copied); or `Contested` |
 * | Paid | `Settling` or `Settled`, with no void reason |
 * | Void | `Settling` or `Settled`, with a void reason (a void of the Cake's, the team's, the admin's, or a cancel) |
 *
 * A pot stores no outcome: its Cake holds the winners, and the pot the void reason, so "Void" is read from
 * `void_reason` [PROP: until Sprint 50 settles a pot, no pot reaches Settling but by a creator's cancel]. "Closed" has
 * no transaction: it comes from the clock, or from the lock, which the caller that read the Cake passes as `locked`
 * (a Cake no longer open always locks its pot). A contest at stage 1 is re-read page by page (`pot_reread`); one nobody
 * finishes lapses the pot's own `contest_stage2_secs` after stage 1's deadline, as a campaign's does.
 */
import type { Pot } from "../idl/generated/accounts";
import { CakeState } from "../idl/generated/types";
import { ContestStage, Status, VoidReason } from "./constants";
import type { ChainTime } from "./rpc";
import type { PublicView } from "./view";

export type PotPublicView = Omit<PublicView, "closedBecause"> & {
  /** Why a pot that is still `Open` in the program shows as Closed. */
  closedBecause: "entriesClosed" | "locked" | null;
};

type PotClock = Pick<
  Pot,
  | "status"
  | "voidReason"
  | "entriesCloseAt"
  | "reviewEndsAt"
  | "contestState"
  | "contestStageEndsAt"
  | "contestStage2Secs"
>;

/** A contested pot's stage, its deadline, when it lapses and whether it has at chain time `chain`. */
function contestOf(pot: PotClock, chain: ChainTime) {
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

/** The public state of `pot` at chain time `chain`. Throws on a status the program never writes. */
export function potPublicState(
  pot: PotClock,
  chain: ChainTime,
  opts: { locked?: boolean; cake?: { state: CakeState } } = {},
): PotPublicView {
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
  switch (pot.status) {
    case Status.Open: {
      const locked = opts.locked === true || (opts.cake !== undefined && opts.cake.state !== CakeState.Open);
      const closedBecause =
        chain.unixTimestamp >= pot.entriesCloseAt ? ("entriesClosed" as const) : locked ? ("locked" as const) : null;
      return { ...base, state: closedBecause ? "Closed" : "Open", closedBecause, asOf: chain };
    }
    case Status.InReview:
    case Status.Contested: {
      const contested = pot.status === Status.Contested;
      return {
        ...base,
        state: "InReview",
        contested,
        reviewEndsAt: pot.reviewEndsAt,
        windowEnded: chain.unixTimestamp >= pot.reviewEndsAt,
        ...(contested ? contestOf(pot, chain) : {}),
        asOf: chain,
      };
    }
    case Status.Settling:
    case Status.Settled: {
      const state = pot.voidReason === VoidReason.None ? "Paid" : "Void";
      return { ...base, state, settled: pot.status === Status.Settled, asOf: chain };
    }
    default:
      throw new Error(`no pot status ${pot.status as number}`);
  }
}
