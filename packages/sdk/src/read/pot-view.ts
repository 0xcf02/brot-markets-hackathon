/**
 * Purpose: a pot's public state (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 5.2 and 7.8; BR-05 for a campaign): Open,
 *          Closed, In review, Final (not paid yet), Paid or Void, computed by one function from what the program recorded in the `Pot` and
 *          the CHAIN's time (the Clock sysvar, `readChainTime`), never the device's clock (A-7), with the same words
 *          and the same contest rules as a campaign's (./view.ts): one review and one contest for the whole question.
 * Version: 0.4.0 (Sprint 50's fix round: a review or a contest nobody acted in is `Final` at its lapse, as the program's
 *          `final_since` says, with the backstop counted from there; 0.3.0, Sprint 50: the snapshot's mode, the tally's and
 *          the payments' progress, the backstop's date, `Refunded`;
 *          0.2.0, the fix round: a final pot not yet settled is `Final`, never Paid; the lock is the program's; 0.1.0)
 * Sprint:  49 (lane qw: the pot in the SDK); 50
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
 * lapses, and the question is final at the lapse (`final_since`, pots/finality.rs: an unreviewed result at
 * `review_ends_at`, a stage 2 at its deadline, a stage 1 `contest_stage2_secs` after its deadline): `finalSince` is that
 * moment, `lapsed` says no act wrote it, and the 30-day backstop counts from it. `windowEnded`, `contestLapsed` stay for a
 * pot read before the lapse.
 * A cancel is `Settled` at once. "Closed" has no transaction: it comes from the clock, or from the lock, which the
 * caller passes as `locked` or by the Cake it read (`state` not `Open`, or `infoAt` set: the program's `PotLocked`). A contest at stage 1 is re-read page by page (`pot_reread`); one nobody
 * finishes lapses the pot's own `contest_stage2_secs` after stage 1's deadline, as a campaign's does.
 */
import { CakeState } from "../idl/generated/types";
import { PotSettleMode } from "../idl/generated/types";
import { Status, VoidReason } from "./constants";
import { contestOf, progressOf, type PotClock, type PotProgress } from "./pot-view-parts";
export type { PotProgress } from "./pot-view-parts";
import { QUESTION_CONSTANTS } from "./questions-constants";
import type { ChainTime } from "./rpc";
import type { PublicView } from "./view";

export type PotPublicView = Omit<PublicView, "closedBecause" | "state"> & {
  state: PublicView["state"] | "Final" | "Refunded";
  /** The mode the snapshot took, once there is one (`Settling` or `Settled`): `Split`, `OneSided`, `NobodyRight`, `Refund`. */
  settleMode: PotSettleMode | null;
  /** The pot's progress to payment; `null` while it is open or in review. */
  progress: PotProgress | null;
  /** When a final pot nobody finalized may be settled as a refund (`final_at` plus 30 days), else `null`. */
  backstopAt: bigint | null;
  /** Why a pot that is still `Open` in the program shows as Closed. */
  closedBecause: "entriesClosed" | "locked" | null;
  /** An act of the review or the contest wrote `final_at`, or its window lapsed, and the snapshot is not taken: `Final`. */
  final: boolean;
  /** The moment the question became final (`final_at`, else the lapse), or `null` while it is not. */
  finalSince: bigint | null;
  /** The question is final because its window lapsed with no act, not because an act wrote `final_at`. */
  lapsed: boolean;
  /** A final pot's void reason (`VoidReason.None` when the result stands), so a page can say what was decided. */
  voidReason: VoidReason;
};

/** The public state of `pot` at chain time `chain`. Throws on a status the program never writes. */
export function potPublicState(
  pot: PotClock,
  chain: ChainTime,
  opts: { locked?: boolean; cake?: { state: CakeState; infoAt: bigint } } = {},
): PotPublicView {
  const base = {
    closedBecause: null,
    final: false,
    finalSince: null,
    lapsed: false,
    voidReason: pot.voidReason,
    settleMode: null,
    progress: null,
    backstopAt: null,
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
      // writes `final_at`; a window nobody acted in lapses, and the question is final at the lapse (`final_since`).
      const contest = contested ? contestOf(pot, chain) : null;
      const lapsedAt = contested ? (contest!.contestLapsed ? contest!.contestLapsesAt : null) : pot.reviewEndsAt;
      const since =
        pot.finalAt !== 0n ? pot.finalAt : lapsedAt !== null && chain.unixTimestamp >= lapsedAt ? lapsedAt : null;
      if (since !== null) {
        const backstopAt = since + BigInt(QUESTION_CONSTANTS.POT_FINALIZE_LIMIT_SECS);
        return {
          ...base,
          state: "Final",
          final: true,
          finalSince: since,
          lapsed: pot.finalAt === 0n,
          progress: progressOf(pot),
          backstopAt,
          asOf: chain,
        };
      }
      return {
        ...base,
        state: "InReview",
        contested,
        reviewEndsAt: pot.reviewEndsAt,
        windowEnded: false,
        ...(contest ?? {}),
        asOf: chain,
      };
    }
    case Status.Settling:
    case Status.Settled: {
      // After `pot_finalize`: a void is Void, a refund with no void (no entry at all, a cancel) is Refunded, the rest Paid.
      const state =
        pot.voidReason !== VoidReason.None ? "Void" : pot.settleMode === PotSettleMode.Refund ? "Refunded" : "Paid";
      const settled = pot.status === Status.Settled;
      return { ...base, state, settled, settleMode: pot.settleMode, progress: progressOf(pot), asOf: chain };
    }
    default:
      throw new Error(`no pot status ${pot.status as number}`);
  }
}
