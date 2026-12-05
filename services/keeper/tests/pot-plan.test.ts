/**
 * Purpose: the keeper's plan of a pot (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1, 7.2 and 7.8; Sprint 50, lane qs), pure, on
 *          pots as their accounts hold them: nothing before the Cake is resolved; the tally of every join in pages, a
 *          void's reading no weight; the snapshot once the question is final (an act, the window's end, a contest's
 *          lapse) and every join tallied, or, 30 days after it became final, the backstop with no tally; the payments by
 *          the pot's marks (each tallied entry, the fee only once every entry is settled, a house pot's share never the
 *          creator's, the opening prize, each sponsor's place and the creator's own as the fourth bit); the close only
 *          when everything is done and the pot is `Settled`; a refunded pot's joins tallied for their rent. No cluster.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";
import { CakeState, ContestStage, Origin, PotSettleMode, QUESTION_CONSTANTS, Status, VoidReason } from "@brot/sdk/read";

import type { PotAt, PotEntryAt } from "../src/pot-chain";
import { JOINS_PER_TALLY, needsPotEntries, planPot, potStepKey, tallyOpen } from "../src/pot-plan";

const at32 = (c: string) => c.repeat(32) as Address;
const [POT, CAKE, CREATOR, PAYER, QUESTION] = ["P", "C", "R", "Y", "Q"].map(at32) as [
  Address,
  Address,
  Address,
  Address,
  Address,
];
const ZERO = "11111111111111111111111111111111" as Address;
const [A, B, SPONSOR] = ["a", "b", "s"].map(at32) as [Address, Address, Address];
const NOW = 1_800_100_000n;
const chain = (t = NOW) => ({ slot: 1n, epoch: 1n, unixTimestamp: t });

const sponsors = (...taken: Address[]) =>
  [0, 1, 2].map((i) => ({ sponsor: taken[i] ?? ZERO, amount: taken[i] ? 5n : 0n, brotPart: 0n }));

/** A pot as its account holds it, `over` laid on a pot in review whose Cake is resolved and nothing settled. */
function pot(over: Record<string, unknown> = {}, cake: CakeState | null = CakeState.Resolved): PotAt {
  return {
    address: POT as never,
    cakeAt: CAKE as never,
    cake: cake === null ? null : ({ state: cake } as never),
    pot: {
      ...{ status: Status.InReview, settleMode: PotSettleMode.Split, voidReason: VoidReason.None, origin: Origin.Paid },
      ...{ creator: CREATOR, payer: PAYER, question: QUESTION, entryCount: 2, entriesSettled: 0, joinCount: 3 },
      ...{ joinsTallied: 3, finalAt: 0n, reviewEndsAt: NOW - 10n, entriesCloseAt: NOW - 1_000n },
      ...{ contestState: ContestStage.None, contestStageEndsAt: 0n, contestStage2Secs: 172_800 },
      ...{ sponsors: sponsors(), creatorPrizeLamports: 0n, feeCollected: 0, prizeSettled: 0, creatorShareSettled: 0 },
      ...{ prizesSettled: 0, backstop: 0, snapshot: { share: 10n } },
      ...over,
    } as never,
  };
}

const entry = (baker: string, answer: number, joins: number, tallied: number): PotEntryAt => ({
  address: `${baker}${answer}` as never,
  lamports: 1n,
  entry: { baker, answer, joinCount: joins, joinsTallied: tallied } as never,
});
const kinds = (steps: ReturnType<typeof planPot>) => steps.map((s) => s.kind);

describe("a pot in review", () => {
  test("an open pot has no step (the Cake duties' records and resolution come first)", () => {
    expect(planPot(pot({ status: Status.Open }, CakeState.Open), [], chain())).toEqual([]);
  });

  test("its joins are tallied in pages of 20 once the Cake is resolved, never before", () => {
    const entries = [entry(A, 1, 45, 0), entry(B, 0, 2, 2)];
    const at = pot({ joinCount: 47, joinsTallied: 2 });
    const steps = planPot(at, entries, chain());
    expect(steps.map((s) => (s.kind === "tally" ? [s.baker, s.from, s.to] : null))).toEqual([
      [A, 0, JOINS_PER_TALLY],
      [A, 20, 40],
      [A, 40, 45],
    ]);
    expect(new Set(steps.map(potStepKey)).size).toBe(3);
    expect(planPot(pot({ joinCount: 47, joinsTallied: 2 }, CakeState.Open), entries, chain())).toEqual([]);
    expect(planPot(pot({ joinCount: 47, joinsTallied: 2 }, null), entries, chain())).toEqual([]);
  });

  test("no page is tallied while the review window runs (the program answers PotNotFinal): only once the question is final", () => {
    const entries = [entry(A, 1, 3, 0)];
    const running = pot({ joinsTallied: 0, joinCount: 3, reviewEndsAt: NOW + 3_600n });
    expect(planPot(running, entries, chain())).toEqual([]);
    expect(needsPotEntries(running, chain())).toBe(false); // and its entries are not even listed
    expect(
      kinds(
        planPot(
          pot({ joinsTallied: 0, joinCount: 3, reviewEndsAt: NOW + 3_600n, finalAt: NOW - 1n }),
          entries,
          chain(),
        ),
      ),
    ).toEqual(["tally"]);
    expect(kinds(planPot(pot({ joinsTallied: 0, joinCount: 3 }), entries, chain()))).toEqual(["tally"]); // window over
  });

  test("a partly tallied entry resumes at its cursor", () => {
    const steps = planPot(pot({ joinCount: 30, joinsTallied: 12 }), [entry(A, 1, 30, 12)], chain());
    expect(steps).toMatchObject([{ kind: "tally", from: 12, to: 30 }]);
  });

  test("the snapshot waits for the window's end, a contest's lapse or an act, and for every join tallied", () => {
    expect(kinds(planPot(pot(), [], chain()))).toEqual(["finalize"]);
    expect(planPot(pot({ reviewEndsAt: NOW + 5n }), [], chain())).toEqual([]);
    expect(kinds(planPot(pot({ reviewEndsAt: NOW + 5n, finalAt: NOW - 1n }), [], chain()))).toEqual(["finalize"]);
    const contest = { status: Status.Contested, contestState: ContestStage.Stage1, contestStageEndsAt: NOW + 100n };
    expect(planPot(pot(contest), [], chain())).toEqual([]);
    const lapsed = { ...contest, contestStageEndsAt: NOW - 200_000n };
    expect(kinds(planPot(pot(lapsed), [], chain()))).toEqual(["finalize"]);
    // An untallied join first: tally, not the snapshot.
    expect(kinds(planPot(pot({ joinsTallied: 2 }), [entry(A, 1, 3, 2)], chain()))).toEqual(["tally"]);
  });

  test("a void reads no weight: it is finalized with joins untallied, and its joins are not tallied first", () => {
    const void_ = pot({ joinsTallied: 0, voidReason: VoidReason.MissedWindow }, CakeState.Void);
    expect(tallyOpen(void_, chain())).toBe(false);
    expect(kinds(planPot(void_, [entry(A, 1, 3, 0)], chain()))).toEqual(["finalize"]);
  });

  test("30 days after the question became final, an untallied pot is finalized with no tally (the backstop)", () => {
    const limit = BigInt(QUESTION_CONSTANTS.POT_FINALIZE_LIMIT_SECS);
    const stuck = (now: bigint) =>
      planPot(pot({ joinsTallied: 1, reviewEndsAt: NOW - 10n }), [entry(A, 1, 3, 1)], chain(now));
    expect(kinds(stuck(NOW))).toEqual(["tally"]);
    expect(kinds(stuck(NOW - 10n + limit - 1n))).toEqual(["tally"]);
    expect(kinds(stuck(NOW - 10n + limit))).toEqual(["finalize"]);
  });
});

describe("a finalized pot", () => {
  const settling = (over: Record<string, unknown> = {}) => pot({ status: Status.Settling, ...over });

  test("each tallied entry is paid; the fee, the share and the prizes wait only on their own marks", () => {
    const entries = [entry(A, 1, 2, 2), entry(B, 0, 1, 1)];
    const steps = planPot(settling(), entries, chain());
    expect(steps.map((s) => [s.kind, "baker" in s ? s.baker : null])).toEqual([
      ["settleEntry", A],
      ["settleEntry", B],
      ["creatorShare", null],
      ["settlePrize", null],
    ]);
    // The fee waits for every entry; a settled mark is never planned again.
    const done = settling({ entriesSettled: 2, feeCollected: 1, creatorShareSettled: 1, prizeSettled: 1 });
    expect(planPot(done, [], chain())).toEqual([]);
    expect(kinds(planPot(settling({ entriesSettled: 2 }), [], chain()))).toEqual([
      "collectFee",
      "creatorShare",
      "settlePrize",
    ]);
  });

  test("an entry not fully tallied is not paid; a refunded pot's joins are tallied for their rent first", () => {
    const entries = [entry(A, 1, 3, 1)];
    expect(kinds(planPot(settling(), entries, chain()))).toEqual(["creatorShare", "settlePrize"]);
    const refund = settling({ settleMode: PotSettleMode.Refund, joinCount: 3, joinsTallied: 1, backstop: 1 });
    expect(kinds(planPot(refund, entries, chain()))).toEqual(["tally", "settlePrize"]);
  });

  test("a house pot's share is Brot's: the creator's share is never planned, and the fee collects it", () => {
    const house = settling({ origin: Origin.House, entriesSettled: 2 });
    expect(kinds(planPot(house, [], chain()))).toEqual(["collectFee", "settlePrize"]);
  });

  test("a sponsor's prize by its mark, the creator's own as the fourth bit", () => {
    const prized = settling({
      entriesSettled: 2,
      feeCollected: 1,
      creatorShareSettled: 1,
      prizeSettled: 1,
      sponsors: sponsors(SPONSOR, B),
      creatorPrizeLamports: 9n,
      prizesSettled: 0b0001, // the first place is paid
    });
    const steps = planPot(prized, [], chain());
    expect(steps).toMatchObject([
      { kind: "sponsorPrize", sponsor: B },
      { kind: "sponsorPrize", sponsor: CREATOR },
    ]);
    expect(planPot({ ...prized, pot: { ...prized.pot, prizesSettled: 0b1011 } } as PotAt, [], chain())).toEqual([]);
  });

  test("the close comes when every mark is done and the pot is Settled, with its stored payer and question", () => {
    const done = {
      ...{ entriesSettled: 2, feeCollected: 1, creatorShareSettled: 1, prizeSettled: 1 },
      ...{ sponsors: sponsors(SPONSOR), prizesSettled: 0b0001 },
    };
    expect(planPot(settling(done), [], chain())).toEqual([]);
    expect(planPot(pot({ status: Status.Settled, ...done }), [], chain())).toEqual([
      { kind: "close", pot: POT, rentPayer: PAYER, question: QUESTION },
    ]);
    // A cancelled pot is Settled at once, a refund with no share, its prize and its fee waiting, and no entry.
    const refund = { entryCount: 0, entriesSettled: 0, joinCount: 0, joinsTallied: 0, snapshot: { share: 0n } };
    const cancelled = pot({ status: Status.Settled, settleMode: PotSettleMode.Refund, ...refund });
    expect(kinds(planPot(cancelled, [], chain()))).toEqual(["collectFee", "settlePrize"]);
    // A share of zero is due to no one and counts as settled, as `pot_close` counts it.
    const paid = pot({
      status: Status.Settled,
      settleMode: PotSettleMode.Refund,
      feeCollected: 1,
      prizeSettled: 1,
      ...refund,
    });
    expect(kinds(planPot(paid, [], chain()))).toEqual(["close"]);
  });
});
