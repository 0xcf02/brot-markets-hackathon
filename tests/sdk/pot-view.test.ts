/**
 * Purpose: a pot's public state from chain time (`potPublicState`, QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 5.2 and
 *          7.8): Open until the entry close or the lock, Closed after either; In review with its window, a contest's
 *          stage, time lock, escalation and lapse by the pot's own `contest_stage2_secs`, as a campaign's; Paid or Void
 *          by the pot's void reason once settling; and a status the program never writes refused. Decoded from the
 *          `Pot`'s own bytes, so the fields are the final layout's. Needs no binary.
 *          Filter: `bun test tests/ -t "a pot's public state"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { sampleBytes } from "../brot/idl";

const at = (unixTimestamp: bigint): R.ChainTime => ({ slot: 1n, epoch: 700n, unixTimestamp });

/** A decoded `Pot` (the IDL's sample bytes under the pot's tag and version) with the fields a state reads set. */
function pot(fields: Partial<R.Pot>): R.Pot {
  const bytes = sampleBytes("Pot");
  bytes.set([R.ACCOUNT_TAG.pot, R.LAYOUT_VERSION.pot], 0);
  const decoded = R.decodePot({ owner: R.PROGRAM_ID, data: bytes });
  return {
    ...decoded,
    status: R.Status.Open,
    voidReason: R.VoidReason.None,
    finalAt: 0n,
    entriesCloseAt: 1_000n,
    reviewEndsAt: 5_000n,
    contestState: R.ContestStage.None,
    contestStageEndsAt: 0n,
    contestStage2Secs: 172_800,
    ...fields,
  };
}

describe("a pot's public state", () => {
  test("Open until the entry close or the lock; Closed after either, with its reason", () => {
    expect(R.potPublicState(pot({}), at(999n))).toMatchObject({ state: "Open", closedBecause: null });
    expect(R.potPublicState(pot({}), at(1_000n))).toMatchObject({ state: "Closed", closedBecause: "entriesClosed" });
    expect(R.potPublicState(pot({}), at(10n), { locked: true })).toMatchObject({
      state: "Closed",
      closedBecause: "locked",
    });
    const cake = (state: R.CakeState, infoAt = 0n) => ({ cake: { state, infoAt } });
    expect(R.potPublicState(pot({}), at(10n), cake(R.CakeState.Open)).state).toBe("Open");
    expect(R.potPublicState(pot({}), at(10n), cake(R.CakeState.Resolved)).closedBecause).toBe("locked");
    expect(R.potPublicState(pot({}), at(10n), cake(R.CakeState.Void)).closedBecause).toBe("locked");
    // The program's lock is also an event recorded on a Cake still open (`info_at` set): every join is `PotLocked`.
    expect(R.potPublicState(pot({}), at(10n), cake(R.CakeState.Open, 5n)).closedBecause).toBe("locked");
    // The clock comes first: a locked pot past its entry close says the entries closed.
    expect(R.potPublicState(pot({}), at(1_000n), { locked: true }).closedBecause).toBe("entriesClosed");
  });

  test("In review: the window, then a contest's stage, time lock, escalation and lapse", () => {
    const review = pot({ status: R.Status.InReview });
    expect(R.potPublicState(review, at(4_999n))).toMatchObject({
      state: "InReview",
      contested: false,
      reviewEndsAt: 5_000n,
      windowEnded: false,
      contestStage: null,
    });
    // At the window's end, with no act, the question is final (`final_since`): Final, from the lapse, 30 days of backstop.
    expect(R.potPublicState(review, at(5_000n))).toMatchObject({
      state: "Final",
      final: true,
      lapsed: true,
      finalSince: 5_000n,
      backstopAt: 5_000n + 2_592_000n,
    });
    const stage1 = pot({
      status: R.Status.Contested,
      contestState: R.ContestStage.Stage1,
      contestStageEndsAt: 90_000n,
    });
    expect(R.potPublicState(stage1, at(89_999n))).toMatchObject({
      state: "InReview",
      contested: true,
      contestStage: R.ContestStage.Stage1,
      contestEndsAt: 90_000n,
      contestTimelockEndsAt: 90_000n,
      contestEscalable: true,
      contestLapsesAt: 262_800n,
      contestLapsed: false,
    });
    expect(R.potPublicState(stage1, at(90_000n)).contestEscalable).toBe(false);
    expect(R.potPublicState(stage1, at(262_799n)).state).toBe("InReview");
    expect(R.potPublicState(stage1, at(262_800n))).toMatchObject({
      state: "Final",
      lapsed: true,
      finalSince: 262_800n,
    });
    // The lapse is the pot's own copy, not a default.
    expect(R.potPublicState({ ...stage1, contestStage2Secs: 60 }, at(90_060n)).state).toBe("Final");
    const stage2 = { ...stage1, contestState: R.ContestStage.Stage2, contestStageEndsAt: 300_000n };
    expect(R.potPublicState(stage2, at(299_999n))).toMatchObject({
      contestStage: R.ContestStage.Stage2,
      contestTimelockEndsAt: null,
      contestEscalable: false,
      contestLapsesAt: 300_000n,
      contestLapsed: false,
    });
    expect(R.potPublicState(stage2, at(300_000n))).toMatchObject({
      state: "Final",
      lapsed: true,
      finalSince: 300_000n,
    });
  });

  test("an act of the review or the contest makes the question Final, never Paid: nothing is paid before a settlement", () => {
    // `final_at` is written by a confirmation, a team void, a matching re-read and the admin's decision; the status stays.
    const done = (status: R.Status, voidReason: R.VoidReason) =>
      R.potPublicState(pot({ status, voidReason, finalAt: 4_000n }), at(4_001n));
    expect(done(R.Status.InReview, R.VoidReason.None)).toMatchObject({ state: "Final", final: true, settled: false });
    expect(done(R.Status.InReview, R.VoidReason.TeamHouseFailure)).toMatchObject({
      ...{ state: "Final", final: true, voidReason: R.VoidReason.TeamHouseFailure },
    });
    expect(done(R.Status.Contested, R.VoidReason.None)).toMatchObject({ state: "Final", final: true, settled: false });
    for (const status of [R.Status.InReview, R.Status.Contested])
      expect(done(status, R.VoidReason.None).state).not.toBe("Paid");
    // An act wins over the lapse (its own time), and a window still running is not final.
    expect(R.potPublicState(pot({ status: R.Status.InReview, finalAt: 4_000n }), at(9_000n))).toMatchObject({
      state: "Final",
      lapsed: false,
      finalSince: 4_000n,
    });
    expect(R.potPublicState(pot({ status: R.Status.InReview }), at(4_999n))).toMatchObject({
      state: "InReview",
      final: false,
    });
    expect(R.potPublicState(pot({}), at(1n)).final).toBe(false);
  });

  test("Paid or Void by the pot's void reason; a status the program never writes is refused", () => {
    const of = (status: R.Status, voidReason: R.VoidReason) => R.potPublicState(pot({ status, voidReason }), at(1n));
    expect(of(R.Status.Settling, R.VoidReason.None)).toMatchObject({ state: "Paid", settled: false });
    expect(of(R.Status.Settled, R.VoidReason.None)).toMatchObject({ state: "Paid", settled: true });
    for (const reason of [R.VoidReason.CreatorCancelled, R.VoidReason.MissedWindow, R.VoidReason.TeamHouseFailure])
      expect(of(R.Status.Settled, reason)).toMatchObject({ state: "Void", settled: true });
    expect(() => R.potPublicState(pot({ status: 9 as R.Status }), at(1n))).toThrow("no pot status 9");
  });

  test("Sprint 50: the tally's progress and the backstop while Final; the snapshot's mode and each payment after", () => {
    const final = R.potPublicState(
      pot({
        status: R.Status.InReview,
        finalAt: 4_000n,
        joinCount: 9,
        joinsTallied: 4,
        entryCount: 3,
        entriesSettled: 0,
      }),
      at(4_001n),
    );
    expect(final).toMatchObject({ state: "Final", settleMode: null, backstopAt: 4_000n + 2_592_000n });
    expect(final.progress).toMatchObject({ joinsTallied: 4, joinCount: 9, entriesSettled: 0, entryCount: 3 });
    // Before the snapshot nothing is paid and no mode is taken; an open pot and a pot in review show no progress.
    expect(R.potPublicState(pot({}), at(1n))).toMatchObject({ progress: null, settleMode: null, backstopAt: null });
    expect(R.potPublicState(pot({ status: R.Status.InReview }), at(1n)).progress).toBeNull();
    // After it: a Split, a one-sided or a nobody-right pot is Paid; a refund with no void is Refunded; a void is Void.
    const settling = (fields: Partial<R.Pot>) =>
      R.potPublicState(pot({ status: R.Status.Settling, voidReason: R.VoidReason.None, ...fields }), at(1n));
    for (const mode of [R.PotSettleMode.Split, R.PotSettleMode.OneSided, R.PotSettleMode.NobodyRight])
      expect(settling({ settleMode: mode })).toMatchObject({ state: "Paid", settleMode: mode });
    expect(settling({ settleMode: R.PotSettleMode.Refund })).toMatchObject({ state: "Refunded", settled: false });
    const voided = settling({ settleMode: R.PotSettleMode.Refund, voidReason: R.VoidReason.MissedWindow });
    expect(voided).toMatchObject({ state: "Void", settleMode: R.PotSettleMode.Refund });
    const paid = settling({
      entryCount: 5,
      entriesSettled: 2,
      feeCollected: 1,
      prizeSettled: 0,
      creatorShareSettled: 1,
      prizesSettled: 0b101,
      shareReserved: 0n,
    });
    expect(paid.progress).toEqual({
      joinsTallied: paid.progress!.joinsTallied,
      joinCount: paid.progress!.joinCount,
      entriesSettled: 2,
      entryCount: 5,
      feeCollected: true,
      openingPrizeSettled: false,
      creatorShareSettled: true,
      creatorShareReserved: false,
      sponsorPrizesSettled: 0b101,
    });
  });

  test("a creator's share its empty wallet could not take is reserved for the close: not settled, and said so", () => {
    const at = (shareReserved: bigint) =>
      R.potPublicState(
        pot({ status: R.Status.Settling, settleMode: R.PotSettleMode.Split, creatorShareSettled: 1, shareReserved }),
        { slot: 1n, epoch: 700n, unixTimestamp: 1n },
      ).progress!;
    expect([at(0n).creatorShareSettled, at(0n).creatorShareReserved]).toEqual([true, false]);
    expect([at(5n).creatorShareSettled, at(5n).creatorShareReserved]).toEqual([false, true]);
    // The mirror of `share_for_close`: a SOL pot paid by its creator, to a wallet that holds nothing and would stay below the rent.
    const sol = { currency: R.Currency.Sol, payer: "a" as never, creator: "a" as never };
    expect(R.potShareReserved(sol, 0n, 100n, 890_880n)).toBe(true);
    expect(R.potShareReserved(sol, 1n, 100n, 890_880n)).toBe(false);
    expect(R.potShareReserved(sol, 0n, 890_880n, 890_880n)).toBe(false);
    expect(R.potShareReserved({ ...sol, payer: "b" as never }, 0n, 100n, 890_880n)).toBe(false);
    expect(R.potShareReserved({ ...sol, currency: R.Currency.Usdc }, 0n, 100n, 890_880n)).toBe(false);
  });
});
