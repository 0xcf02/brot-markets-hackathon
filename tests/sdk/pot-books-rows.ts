/**
 * Purpose: the three kinds Sprint 49 added to tests/vectors/pot-vectors.csv (programs/brot-markets/tests/
 *          pot_vectors_support/books_rows.rs and snapshot_rows.rs, lane qp), replayed through the SDK's pot math to the
 *          lamport, refusals included: `refund_sums` (the backstop's sums over raw books), `guess_sums` (a guess pot's
 *          sums on its confirming pass, `guessPotSums`) and `snapshot` (`potSnapshot` on raw sums: a guess pot's snapshot
 *          in every mode it reaches, and the books `pot_tally` has not read, `InvariantViolated`). Called by
 *          ./pot-vectors.test.ts; the React Native bundle has the same rows in tests/react-native/entries/rows-books.js.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import * as R from "@brot/sdk/read";

import { attempt, show } from "./vectors";

const VERDICTS: Record<string, R.PotVerdict> = {
  Decided: { kind: "Decided" },
  VoidHouse: { kind: "Void", voidClass: "HouseFailure" },
  VoidOutside: { kind: "Void", voidClass: "OutsideCause" },
};

/** `books_rows.rs` `sums_of`: the nine sums as the Rust prints them. */
const sumsText = (s: R.PotSums) =>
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

/** `refund_rows`: each answer `pool:late:turbo:late_turbo:weighted:weighted_turbo`. */
export function refundRow([list]: string[]): string {
  const books = list!.split("|").map((b) => {
    const [pool, late, turbo, lateTurbo, weighted, weightedTurbo] = b.split(":").map(BigInt);
    return {
      pool: pool!,
      late: late!,
      turbo: turbo!,
      lateTurbo: lateTurbo!,
      weighted: weighted!,
      weightedTurbo: weightedTurbo!,
    };
  });
  return show(attempt(() => sumsText(R.refundSums(books))));
}

/** `guess_sum_rows`: `stake_within;stake_inside;turbo_within;weighted_within;weighted_turbo_within;early;early_turbo;late;late_turbo`. */
export function guessSumsRow(i: string[]): string {
  const [within, inside, turboWithin, weightedWithin, weightedTurboWithin, early, earlyTurbo, late, lateTurbo] =
    i.map(BigInt);
  const pass = {
    stakeWithin: within!,
    stakeInside: inside!,
    weightedInside: 0n,
    turboWithin: turboWithin!,
    weightedWithin: weightedWithin!,
    weightedTurboWithin: weightedTurboWithin!,
  };
  return show(attempt(() => sumsText(R.guessPotSums(pass, early!, earlyTurbo!, late!, lateTurbo!))));
}

/** `snapshot_rows`: `verdict;sums (nine);guess;prize;opening_fee;sponsor_prize;fee_bps;fee_cap_bps;one_sided;share`. */
export function snapshotRow(i: string[]): string {
  const [name, ...rest] = i;
  const s = rest.slice(0, 9).map(BigInt);
  const [guess, prize, openingFee, sponsor, fee, cap, oneSided, share] = rest.slice(9);
  const sums: R.PotSums = {
    right: s[0]!,
    wrong: s[1]!,
    weightedRight: s[2]!,
    turboRight: s[3]!,
    turboWrong: s[4]!,
    weightedTurboRight: s[5]!,
    late: s[6]!,
    lateTurbo: s[7]!,
    holders: Number(s[8]),
  };
  return show(
    attempt(() => {
      const n = R.potSnapshot({
        verdict: VERDICTS[name!]!,
        sums,
        guess: guess === "true",
        prize: BigInt(prize!),
        openingFee: BigInt(openingFee!),
        sponsorPrize: BigInt(sponsor!),
        feeBps: Number(fee),
        feeCapBps: Number(cap),
        oneSidedFeeBps: Number(oneSided),
        creatorShareBps: Number(share),
      });
      const books = [n.right, n.wrong, n.weightedRight, n.refundedLate, n.fee, n.share, n.shareFromFee, n.fromPot];
      return [R.PotSettleMode[n.mode], ...books, n.distributable, n.brotKeeps, n.toOpener].join(";");
    }),
  );
}
