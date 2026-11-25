/**
 * Purpose: a pot's public state (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 5.2 and 7.8; BR-05 for a campaign): Open,
 *          Closed, In review, Final (not paid yet), Paid or Void, computed by one function from what the program recorded in the `Pot` and
 *          the CHAIN's time (the Clock sysvar, `readChainTime`), never the device's clock (A-7), with the same words
 *          and the same contest rules as a campaign's (./view.ts): one review and one contest for the whole question.
 * Version: 0.2.0 (the fix round: a final pot not yet settled is `Final`, never Paid; the lock is the program's; 0.1.0)
 * Sprint:  49 (lane qw: the pot in the SDK)
 *
 * | Public state | In the program |
 * |---|---|
 * | Open | `Open`, entries allowed |
 * | Closed | `Open`, with chain time at or past `entries_close_at`, or the pot locked by its Cake (section 3.4) |
 * | In review | `InReview` (put there by `cake_resolve`, with the window the pot copied); or `Contested`; `final_at` zero |
 * | Final | `InReview` or `Contested` with `final_at` set (below): the question is decided, nothing is paid yet |
 * | Paid | `Settling` or `Settled`, with no void reason |
 * | Void | `Settling` or `Settled`, with a void reason (the Cake's, the team's, the admin's, a cancel) |
 *
 * A pot stores no outcome: its Cake holds the winners, and the pot the void reason, so "Void" is read from
 * `void_reason`. Final (pots/finality.rs [PROP, lane qp's]): in a pot each act of the review or the contest only writes
 * `final_at`, and the status stays until Sprint 50's `pot_finalize` takes the snapshot, so an `InReview` or `Contested`
 * pot with `final_at` set is no longer in review, and nothing is paid: it reads `Final`, with `voidReason` saying whether
 * the question was voided, never "Paid" (the site's word for it is Sprint 50's and Ronaldo's). A window nobody acted in
 * lapses and stays "In review" (`windowEnded`, `contestLapsed`) until then: Sprint 50 treats a lapse and an act alike.
 * A cancel is `Settled` at once. "Closed" has no transaction: it comes from the clock, or from the lock, which the
 * caller passes as `locked` or by the Cake it read (`state` not `Open`, or `infoAt` set: the program's `PotLocked`). A contest at stage 1 is re-read page by page (`pot_reread`); one nobody
 * finishes lapses the pot's own `contest_stage2_secs` after stage 1's deadline, as a campaign's does.
 */
import type { Pot } from "../idl/generated/accounts";
import { CakeState } from "../idl/generated/types";
import { ContestStage, Status, VoidReason } from "./constants";
import type { ChainTime } from "./rpc";
import type { PublicView } from "./view";

export type PotPublicView = Omit<PublicView, "closedBecause" | "state"> & {
  state: PublicView["state"] | "Final";
  /** Why a pot that is still `Open` in the program shows as Closed. */
  closedBecause: "entriesClosed" | "locked" | null;
  /** An act of the review or the contest wrote `final_at`, and the snapshot is not taken: the state is `Final`. */
  final: boolean;
  /** A final pot's void reason (`VoidReason.None` when the result stands), so a page can say what was decided. */
  voidReason: VoidReason;
};

type PotClock = Pick<
  Pot,
  | "status"
  | "voidReason"
  | "finalAt"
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
  opts: { locked?: boolean; cake?: { state: CakeState; infoAt: bigint } } = {},
): PotPublicView {
  const base = {
    closedBecause: null,
    final: false,
    voidReason: pot.voidReason,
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
      const cake = opts.cake;
      const locked =
        opts.locked === true || (cake !== undefined && (cake.state !== CakeState.Open || cake.infoAt !== 0n));
      const closedBecause =
        chain.unixTimestamp >= pot.entriesCloseAt ? ("entriesClosed" as const) : locked ? ("locked" as const) : null;
      return { ...base, state: closedBecause ? "Closed" : "Open", closedBecause, asOf: chain };
    }
    case Status.InReview:
    case Status.Contested: {
      const contested = pot.status === Status.Contested;
      // An act of the review or the contest (a confirmation, a void, a re-read that matched, the admin's decision)
      // writes `final_at`; a window nobody acted in lapses and stays "In review", with `windowEnded` or `contestLapsed`.
      if (pot.finalAt !== 0n) {
        return { ...base, state: "Final", final: true, asOf: chain };
      }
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
