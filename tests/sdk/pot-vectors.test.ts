/**
 * Purpose: X0.3, the TypeScript half, sixth file: every vector of tests/vectors/pot-vectors.csv
 *          (programs/brot-markets/tests/math_vectors_pot.rs and pot_vectors_support/, lane qp, Sprint 48) replayed
 *          through the SDK's pot math to the lamport, refusals included: each `pot` row's joins made into entries as
 *          `pot_tally` will (`curveWeight`, `weightedAmount`), its books, sums, snapshot, Turbo snapshot and every
 *          entry's payout and Turbo; Brot's fee (`pot_fee`); weighted amounts; the curve; weighted shares near
 *          `u64::MAX` (`wide`); and the guess's radius pass (`guess`); since Sprint 49 the backstop's sums
 *          (`refund_sums`), a guess pot's sums (`guess_sums`) and `pot_snapshot` on raw sums (`snapshot`), in
 *          ./pot-books-rows.ts. The React Native bundle replays the same rows (tests/react-native/entries/rows-pot.js,
 *          rows-books.js). Needs no binary. Filter: `bun test tests/ -t "pot vectors"`.
 * Version: 0.2.0 (Sprint 49: the three kinds lane qp added; 0.1.0)
 * Sprint:  48 (lane qw, second pass); 49
 */
import { describe, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { guessSumsRow, refundRow, snapshotRow } from "./pot-books-rows";
import { attempt, replayFile, show } from "./vectors";

type Entry = { wallet: number; answer: number; amounts: R.PotEntryAmounts; turbo: R.PotEntryTurbo };

const VERDICTS: Record<string, R.PotVerdict> = {
  Decided: { kind: "Decided" },
  VoidHouse: { kind: "Void", voidClass: "HouseFailure" },
  VoidOutside: { kind: "Void", voidClass: "OutsideCause" },
};
/** `checked_add` on u64, as the generator's `add`. */
const add = (a: bigint, b: bigint): bigint => (a + b > R.U64_MAX ? R.refuse("MathOverflow") : a + b);

/** `pot.rs` `entries`: one entry per wallet and answer, in (wallet, answer) order; a late join whole, unweighted. */
function entriesOf(joins: string[][], period: bigint): Entry[] {
  const map = new Map<number, Entry>();
  for (const [wallet, answer, t, amount, turbo, voucher, late] of joins) {
    const key = Number(wallet) * 256 + Number(answer);
    const zero = { amount: 0n, late: 0n, voucher: 0n, lateVoucher: 0n, weighted: 0n, won: false };
    if (!map.has(key))
      map.set(key, {
        wallet: Number(wallet),
        answer: Number(answer),
        amounts: zero,
        turbo: { turbo: 0n, lateTurbo: 0n, weightedTurbo: 0n },
      });
    const e = map.get(key)!;
    const [a, tb] = [BigInt(amount!), BigInt(turbo!)];
    e.amounts.amount = add(e.amounts.amount, a);
    e.turbo.turbo = add(e.turbo.turbo, tb);
    if (voucher === "1") e.amounts.voucher = add(e.amounts.voucher, a);
    if (late === "1") {
      e.amounts.late = add(e.amounts.late, a);
      e.turbo.lateTurbo = add(e.turbo.lateTurbo, tb);
      if (voucher === "1") e.amounts.lateVoucher = add(e.amounts.lateVoucher, a);
    } else {
      const w = R.curveWeight(0n, period, BigInt(t!));
      e.amounts.weighted = add(e.amounts.weighted, R.weightedAmount(a, w));
      e.turbo.weightedTurbo = add(e.turbo.weightedTurbo, R.weightedAmount(tb, w));
    }
  }
  return [...map.entries()].sort(([x], [y]) => x - y).map(([, e]) => e);
}

/** `settle.rs` `settle` and `pot_row.rs` `row`'s outputs. */
function potRow(i: string[]): string {
  const [, answers, period, verdict, prize, openingFee, sponsor, fee, cap, oneSided, share, turboFee, winners] = i;
  const joins = i[13] === "" ? [] : i[13]!.split("|").map((j) => j.split(":"));
  const settled = attempt(() => {
    const all = entriesOf(joins, BigInt(period!));
    const books: R.AnswerBook[] = Array.from({ length: Number(answers) }, () => ({
      pool: 0n,
      late: 0n,
      turbo: 0n,
      lateTurbo: 0n,
      weighted: 0n,
      weightedTurbo: 0n,
    }));
    for (const e of all) {
      const b = books[e.answer] ?? R.refuse("MathOverflow");
      b.pool = add(b.pool, e.amounts.amount);
      b.late = add(b.late, e.amounts.late);
      b.turbo = add(b.turbo, e.turbo.turbo);
      b.lateTurbo = add(b.lateTurbo, e.turbo.lateTurbo);
      b.weighted = add(b.weighted, e.amounts.weighted);
      b.weightedTurbo = add(b.weightedTurbo, e.turbo.weightedTurbo);
    }
    const sums = R.answerSums(books, Number(winners));
    const snap = R.potSnapshot({
      verdict: VERDICTS[verdict!]!,
      sums,
      guess: false,
      prize: BigInt(prize!),
      openingFee: BigInt(openingFee!),
      sponsorPrize: BigInt(sponsor!),
      feeBps: Number(fee),
      feeCapBps: Number(cap),
      oneSidedFeeBps: Number(oneSided),
      creatorShareBps: Number(share),
    });
    const turbo = R.potTurboSnapshot(snap.mode, sums, Number(turboFee));
    const rule = { ...snap, oneSidedFeeBps: Number(oneSided) };
    const first = joins[0]?.[0];
    const paid = all.map((e) => {
      const won = (Number(winners) & R.answerBit(e.answer)) !== 0;
      const result = attempt(() => {
        const p = R.potEntryPayout(rule, { ...e.amounts, won }, String(e.wallet) === first);
        const t = R.potEntryTurbo(snap.mode, won, turbo, sums.weightedTurboRight, e.turbo);
        return `${p.amount}:${p.oneSidedFee}:${p.voucherToFee}:${t}`;
      });
      return `${e.wallet}:${e.answer}:${result.ok ? `${e.amounts.weighted}:${result.value}` : `ERR:${result.error}`}`;
    });
    const n = snap;
    const head = [R.PotSettleMode[n.mode], n.right, n.wrong, n.weightedRight, n.refundedLate, n.fee, n.share];
    const rest = [n.shareFromFee, n.fromPot, n.distributable, n.brotKeeps, n.toOpener, turbo.fee, turbo.distributable];
    return `${[...head, ...rest].join(";")};${paid.join("|")}`;
  });
  return show(settled);
}

/** `other_rows.rs` `guess_rows`: the pass over every join, then its verdict on the number of counting wallets (Sprint 53, rule CN: each join is one wallet). */
function guessRow([measured, radius, list]: string[]): string {
  const joins: R.GuessJoin[] = list!.split("|").map((j) => {
    const [guess, amount, turbo, weighted, weightedTurbo, counts] = j.split(":").map(BigInt);
    return {
      guess: guess!,
      amount: amount!,
      turbo: turbo!,
      weighted: weighted!,
      weightedTurbo: weightedTurbo!,
      counts: counts === 1n,
    };
  });
  const total = joins.filter((j) => j.counts).length;
  return show(
    attempt(() => {
      const s = R.emptyGuessSums();
      for (const j of joins) R.addGuessJoin(s, j, BigInt(measured!), BigInt(radius!));
      const v = R.radiusVerdict(s, total);
      return [
        s.countWithin,
        s.countInside,
        s.stakeWithin,
        s.turboWithin,
        s.weightedWithin,
        s.weightedTurboWithin,
        v,
      ].join(";");
    }),
  );
}

function replay(kind: string, i: string[]): string {
  const big = (k: number) => BigInt(i[k]!);
  switch (kind) {
    case "pot":
      return potRow(i);
    case "pot_fee":
      return show(attempt(() => R.potFee(big(0), big(1), Number(i[2]), Number(i[3]), i[4] === "true")));
    case "weighted":
      return show(attempt(() => R.weightedAmount(big(0), big(1))));
    case "curve":
      return show(attempt(() => R.curveWeight(big(1), big(2), big(3))));
    case "wide":
      return show(attempt(() => R.weightedShare(big(0), big(1), big(2))));
    case "guess":
      return guessRow(i);
    case "refund_sums":
      return refundRow(i);
    case "guess_sums":
      return guessSumsRow(i);
    case "snapshot":
      return snapshotRow(i);
    default:
      throw new Error(`unknown vector kind ${kind}`);
  }
}

/** Each kind's rows in pot-vectors.csv (programs/brot-markets/tests/math_vectors_pot.rs); tests/react-native/entries/vectors.js holds the same. */
const POT_KINDS = {
  curve: 2010,
  guess: 1500,
  guess_sums: 600,
  pot: 3114,
  pot_fee: 2500,
  refund_sums: 600,
  snapshot: 1500,
  weighted: 1500,
  wide: 500,
};

describe("sdk math matches rust pot vectors", () => {
  test("tests/vectors/pot-vectors.csv: pots, fees, weights, the curve, wide shares, the guess", () => {
    replayFile("tests/vectors/pot-vectors.csv", replay, POT_KINDS);
  });
});
