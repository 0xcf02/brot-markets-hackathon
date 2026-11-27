/**
 * Purpose: the six kinds of tests/vectors/pot-vectors.csv (programs/brot-markets/tests/math_vectors_pot.rs and
 *          pot_vectors_support/, lane qp, Sprint 48): a `pot` made into entries as `pot_tally` will (a weight per join,
 *          floored per join, for its money and its Turbo; a late join whole and outside the weights; one entry per wallet
 *          and answer, in (wallet, answer) order; the first baker the first join's wallet, the joins in time order), then
 *          its books, sums, snapshot, Turbo snapshot and every entry's payout and Turbo; Brot's fee (`pot_fee`);
 *          weighted amounts; the curve; weighted shares near `u64::MAX` (`wide`); and the guess's pass (`guess`), each
 *          passed to `@brot/sdk/read` and printed as the Rust wrote it. The same calls as the Bun replay
 *          (tests/sdk/pot-vectors.test.ts).
 * Version: 0.0.1
 * Sprint:  48 (lane qw, second pass)
 */
import {
  addGuessJoin,
  answerBit,
  answerSums,
  curveWeight,
  emptyGuessSums,
  potEntryPayout,
  potEntryTurbo,
  potFee,
  PotSettleMode,
  potSnapshot,
  potTurboSnapshot,
  radiusVerdict,
  refuse,
  U64_MAX,
  weightedAmount,
  weightedShare,
} from "@brot/sdk/read";

import { attempt, shown } from "./outcome";

const VERDICTS = {
  Decided: { kind: "Decided" },
  VoidHouse: { kind: "Void", voidClass: "HouseFailure" },
  VoidOutside: { kind: "Void", voidClass: "OutsideCause" },
};
/** `checked_add` on u64, as the generator's `add`. */
const add = (a, b) => (a + b > U64_MAX ? refuse("MathOverflow") : a + b);

/** `pot.rs` `entries`. */
function entriesOf(joins, period) {
  const map = new Map();
  for (const [wallet, answer, t, amount, turbo, voucher, late] of joins) {
    const key = Number(wallet) * 256 + Number(answer);
    if (!map.has(key)) {
      const amounts = { amount: 0n, late: 0n, voucher: 0n, lateVoucher: 0n, weighted: 0n, won: false };
      map.set(key, {
        wallet: Number(wallet),
        answer: Number(answer),
        amounts,
        turbo: { turbo: 0n, lateTurbo: 0n, weightedTurbo: 0n },
      });
    }
    const e = map.get(key);
    const [a, tb] = [BigInt(amount), BigInt(turbo)];
    e.amounts.amount = add(e.amounts.amount, a);
    e.turbo.turbo = add(e.turbo.turbo, tb);
    if (voucher === "1") e.amounts.voucher = add(e.amounts.voucher, a);
    if (late === "1") {
      e.amounts.late = add(e.amounts.late, a);
      e.turbo.lateTurbo = add(e.turbo.lateTurbo, tb);
      if (voucher === "1") e.amounts.lateVoucher = add(e.amounts.lateVoucher, a);
    } else {
      const w = curveWeight(0n, period, BigInt(t));
      e.amounts.weighted = add(e.amounts.weighted, weightedAmount(a, w));
      e.turbo.weightedTurbo = add(e.turbo.weightedTurbo, weightedAmount(tb, w));
    }
  }
  return [...map.entries()].sort(([x], [y]) => x - y).map(([, e]) => e);
}

/** `settle.rs` `settle`, printed as `pot_row.rs` `row` prints its outputs. */
function potRow(i) {
  const [, answers, period, verdict, prize, openingFee, sponsor, fee, cap, oneSided, share, turboFee, winners] = i;
  const joins = i[13] === "" ? [] : i[13].split("|").map((j) => j.split(":"));
  const settled = attempt(() => {
    const all = entriesOf(joins, BigInt(period));
    const books = Array.from({ length: Number(answers) }, () => ({
      pool: 0n,
      late: 0n,
      turbo: 0n,
      lateTurbo: 0n,
      weighted: 0n,
      weightedTurbo: 0n,
    }));
    for (const e of all) {
      const b = books[e.answer] ?? refuse("MathOverflow");
      b.pool = add(b.pool, e.amounts.amount);
      b.late = add(b.late, e.amounts.late);
      b.turbo = add(b.turbo, e.turbo.turbo);
      b.lateTurbo = add(b.lateTurbo, e.turbo.lateTurbo);
      b.weighted = add(b.weighted, e.amounts.weighted);
      b.weightedTurbo = add(b.weightedTurbo, e.turbo.weightedTurbo);
    }
    const sums = answerSums(books, Number(winners));
    const snap = potSnapshot({
      verdict: VERDICTS[verdict],
      sums,
      guess: false,
      prize: BigInt(prize),
      openingFee: BigInt(openingFee),
      sponsorPrize: BigInt(sponsor),
      feeBps: Number(fee),
      feeCapBps: Number(cap),
      oneSidedFeeBps: Number(oneSided),
      creatorShareBps: Number(share),
    });
    const turbo = potTurboSnapshot(snap.mode, sums, Number(turboFee));
    const rule = { ...snap, oneSidedFeeBps: Number(oneSided) };
    const first = joins[0] ? joins[0][0] : undefined;
    const paid = all.map((e) => {
      const won = (Number(winners) & answerBit(e.answer)) !== 0;
      const result = attempt(() => {
        const p = potEntryPayout(rule, { ...e.amounts, won }, String(e.wallet) === first);
        const t = potEntryTurbo(snap.mode, won, turbo, sums.weightedTurboRight, e.turbo);
        return `${p.amount}:${p.oneSidedFee}:${p.voucherToFee}:${t}`;
      });
      return `${e.wallet}:${e.answer}:${result.ok ? `${e.amounts.weighted}:${result.value}` : result.text}`;
    });
    const n = snap;
    const fields = [PotSettleMode[n.mode], n.right, n.wrong, n.weightedRight, n.refundedLate, n.fee, n.share];
    fields.push(n.shareFromFee, n.fromPot, n.distributable, n.brotKeeps, n.toOpener, turbo.fee, turbo.distributable);
    return `${fields.join(";")};${paid.join("|")}`;
  });
  return shown(settled);
}

/** `other_rows.rs` `guess_rows`: the pass over every join, then its verdict on the joins' weighted total (summed saturating; Sprint 52, rule (a)). */
function guessRow([measured, radius, list]) {
  const joins = list.split("|").map((j) => {
    const [guess, amount, turbo, weighted, weightedTurbo] = j.split(":").map(BigInt);
    return { guess, amount, turbo, weighted, weightedTurbo };
  });
  const total = joins.reduce((a, j) => (a + j.weighted > U64_MAX ? U64_MAX : a + j.weighted), 0n);
  return shown(
    attempt(() => {
      const s = emptyGuessSums();
      for (const j of joins) addGuessJoin(s, j, BigInt(measured), BigInt(radius));
      const v = radiusVerdict(s, total);
      return [
        s.stakeWithin,
        s.stakeInside,
        s.weightedInside,
        s.turboWithin,
        s.weightedWithin,
        s.weightedTurboWithin,
        v,
      ].join(";");
    }),
  );
}

export const POT_ROWS = {
  pot: potRow,
  pot_fee: ([right, wrong, fee, cap, nobody]) =>
    shown(attempt(() => potFee(BigInt(right), BigInt(wrong), Number(fee), Number(cap), nobody === "true"))),
  weighted: ([amount, weight]) => shown(attempt(() => weightedAmount(BigInt(amount), BigInt(weight)))),
  curve: ([, opens, close, t]) => shown(attempt(() => curveWeight(BigInt(opens), BigInt(close), BigInt(t)))),
  wide: ([weighted, pool, right]) => shown(attempt(() => weightedShare(BigInt(weighted), BigInt(pool), BigInt(right)))),
  guess: guessRow,
};
