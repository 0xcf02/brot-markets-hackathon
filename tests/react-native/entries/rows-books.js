/**
 * Purpose: the three kinds Sprint 49 added to tests/vectors/pot-vectors.csv (programs/brot-markets/tests/
 *          pot_vectors_support/books_rows.rs and snapshot_rows.rs, lane qp): `refund_sums` (the backstop's sums over raw
 *          books), `guess_sums` (a guess pot's sums on its confirming pass) and `snapshot` (`potSnapshot` on raw sums,
 *          a guess pot's included, and the books `pot_tally` has not read), each passed to `@brot/sdk/read` and printed
 *          as the Rust wrote it. The same calls as the Bun replay (tests/sdk/pot-books-rows.ts).
 * Version: 0.0.1
 * Sprint:  49 (lane qw)
 */
import { guessPotSums, PotSettleMode, potSnapshot, refundSums } from "@brot/sdk/read";

import { attempt, shown } from "./outcome";

const VERDICTS = {
  Decided: { kind: "Decided" },
  VoidHouse: { kind: "Void", voidClass: "HouseFailure" },
  VoidOutside: { kind: "Void", voidClass: "OutsideCause" },
};

/** `books_rows.rs` `sums_of`: the nine sums as the Rust prints them. */
const sumsText = (s) =>
  [
    s.right,
    s.wrong,
    s.weightedRight,
    s.turboRight,
    s.turboWrong,
    s.weightedTurboRight,
    s.late,
    s.lateTurbo,
    s.holders,
  ].join(";");

function refundRow([list]) {
  const books = list.split("|").map((b) => {
    const [pool, late, turbo, lateTurbo, weighted, weightedTurbo] = b.split(":").map(BigInt);
    return { pool, late, turbo, lateTurbo, weighted, weightedTurbo };
  });
  return shown(attempt(() => sumsText(refundSums(books))));
}

function guessSumsRow(i) {
  const [within, inside, turboWithin, weightedWithin, weightedTurboWithin, early, earlyTurbo, late, lateTurbo] =
    i.map(BigInt);
  const pass = {
    stakeWithin: within,
    stakeInside: inside,
    weightedInside: 0n,
    turboWithin,
    weightedWithin,
    weightedTurboWithin,
  };
  return shown(attempt(() => sumsText(guessPotSums(pass, early, earlyTurbo, late, lateTurbo))));
}

function snapshotRow(i) {
  const [name, ...rest] = i;
  const s = rest.slice(0, 9).map(BigInt);
  const [guess, prize, openingFee, sponsor, fee, cap, oneSided, share] = rest.slice(9);
  const sums = {
    ...{ right: s[0], wrong: s[1], weightedRight: s[2], turboRight: s[3], turboWrong: s[4] },
    ...{ weightedTurboRight: s[5], late: s[6], lateTurbo: s[7], holders: Number(s[8]) },
  };
  return shown(
    attempt(() => {
      const n = potSnapshot({
        verdict: VERDICTS[name],
        sums,
        guess: guess === "true",
        prize: BigInt(prize),
        openingFee: BigInt(openingFee),
        sponsorPrize: BigInt(sponsor),
        feeBps: Number(fee),
        feeCapBps: Number(cap),
        oneSidedFeeBps: Number(oneSided),
        creatorShareBps: Number(share),
      });
      const books = [n.right, n.wrong, n.weightedRight, n.refundedLate, n.fee, n.share, n.shareFromFee, n.fromPot];
      return [PotSettleMode[n.mode], ...books, n.distributable, n.brotKeeps, n.toOpener].join(";");
    }),
  );
}

export const BOOKS_ROWS = { refund_sums: refundRow, guess_sums: guessSumsRow, snapshot: snapshotRow };
