/**
 * Purpose: section 15's differential test of the SDK's pot snapshot (packages/sdk/src/read/math/pot-snapshot.ts,
 *          QUESTION-FORMATS-SPEC 1.0.4 sections 7.2 and 15) against today's two-sided snapshot vectors
 *          (tests/vectors/snapshot-vectors.csv and snapshot-vectors-tiers.csv, the Rust's own), the SDK's own twin of
 *          lane qp's Rust differential: two answers, every weight at 10,000, settle every non-team row exactly as
 *          today's `snapshot` (refusals included) with the cap at 100%, and with the cap at 5% every row whose fee it
 *          does not bind; at the pot's own rates (10%, capped at 5%) every row whose 10% fee stays under the cap settles
 *          as today's SDK `snapshot` (itself replayed to the lamport against the Rust), and every Split above it takes
 *          the capped fee. A team row is counted apart (a pot computes the share on every pot, the house's too, lane
 *          qp's [PROP]), and so is a row whose early and late money together pass u64 (no pot's book can hold it).
 *          Needs no binary. Filter: `bun test tests/ -t "the pot's differential"`.
 * Version: 0.2.0 (Sprint 48's second pass: on the API aligned to lane qp's Rust)
 * Sprint:  48 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";

/** A refusal as its name, as the vector files print it. */
function tryIt<T>(f: () => T): T | string {
  try {
    return f();
  } catch (error) {
    if (error instanceof R.BrotRefusal) return `ERR:${error.errorName}`;
    throw error;
  }
}

const show = (s: R.PotSnap | string) =>
  typeof s === "string"
    ? s
    : [
        R.PotSettleMode[s.mode],
        s.right,
        s.wrong,
        s.refundedLate,
        s.fee,
        s.share,
        s.shareFromFee,
        s.fromPot,
        s.distributable,
        s.brotKeeps,
        s.toOpener,
      ].join(";");

describe("the pot's differential test", () => {
  test("two answers at full weight settle today's snapshot vectors", () => {
    const n = { rows: 0, capBound: 0, past: 0, team: 0, under: 0, capped: 0 };
    for (const file of ["tests/vectors/snapshot-vectors.csv", "tests/vectors/snapshot-vectors-tiers.csv"]) {
      for (const line of readFileSync(file, "utf8").trim().split("\n").slice(1)) {
        if (!line.startsWith("snapshot,")) continue;
        const [, inputs, expected] = line.split(",");
        const i = inputs!.split(";");
        const [yes, no, lateYes, lateNo] = [1, 2, 3, 4].map((k) => BigInt(i[k]!)) as [bigint, bigint, bigint, bigint];
        if (yes + lateYes > R.U64_MAX || no + lateNo > R.U64_MAX) {
          n.past += 1;
          continue;
        }
        if (i[11] === "true") {
          n.team += 1;
          continue;
        }
        const book = (early: bigint, late: bigint): R.AnswerBook => ({
          pool: early + late,
          late,
          turbo: 0n,
          lateTurbo: 0n,
          weighted: early,
          weightedTurbo: 0n,
        });
        const winners = i[0] === "No" ? 0b10 : 0b01;
        const verdict: R.PotVerdict = i[0]!.startsWith("Void")
          ? { kind: "Void", voidClass: i[0] === "VoidHouse" ? "HouseFailure" : "OutsideCause" }
          : { kind: "Decided" };
        const run = (cap: number, feeBps = Number(i[8])) =>
          tryIt(() =>
            R.potSnapshot({
              verdict,
              sums: R.answerSums([book(yes, lateYes), book(no, lateNo)], winners),
              guess: false,
              prize: BigInt(i[5]!),
              openingFee: BigInt(i[6]!),
              sponsorPrize: BigInt(i[7]!),
              feeBps,
              feeCapBps: cap,
              oneSidedFeeBps: Number(i[9]),
              creatorShareBps: Number(i[10]),
            }),
          );
        expect([line, show(run(10_000))]).toEqual([line, expected]);
        // At a 5% cap, a row is today's whenever its fee stays under the cap.
        const fee = expected!.startsWith("Split") ? BigInt(expected!.split(";")[4]!) : null;
        if (fee !== null && fee <= ((yes + no) * 500n) / 10_000n)
          expect([line, show(run(500))]).toEqual([line, expected]);
        else if (fee !== null) n.capBound += 1;
        // At the pot's rates (10%, capped at 5%): under the cap as today's SDK `snapshot`; above it, the capped fee.
        const today = tryIt(() =>
          R.snapshot({
            verdict: verdict.kind === "Void" ? verdict : { kind: winners === 0b01 ? "Yes" : "No" },
            yesTotal: yes,
            noTotal: no,
            lateYes,
            lateNo,
            prize: BigInt(i[5]!),
            openingFee: BigInt(i[6]!),
            sponsorPrize: BigInt(i[7]!),
            feeBps: 1_000,
            oneSidedFeeBps: Number(i[9]),
            creatorShareBps: Number(i[10]),
            creatorIsTeam: false,
          }),
        );
        const pot = run(500, 1_000);
        if (typeof today !== "string" && typeof pot !== "string" && verdict.kind === "Decided") {
          const [v, l] = winners === 0b01 ? [yes, no] : [no, yes];
          // "L ≤ V" in reals; in integers, the 10% fee rounded up against the 5% cap rounded down.
          const capFee = ((v + l) * 500n) / 10_000n;
          if ((l * 1_000n + 9_999n) / 10_000n <= capFee) {
            const got = [R.PotSettleMode[pot.mode], pot.fee, pot.share, pot.fromPot, pot.distributable, pot.brotKeeps];
            const want = [R.SettleMode[today.mode], today.feeTotal, today.creatorShare, today.fromPot];
            expect([line, ...got]).toEqual([line, ...want, today.distributable, today.brotKeeps]);
            n.under += 1;
          } else if (pot.mode === R.PotSettleMode.Split) {
            expect([line, pot.fee]).toEqual([line, capFee]);
            n.capped += 1;
          }
        }
        n.rows += 1;
      }
    }
    console.log(`pot differential: ${JSON.stringify(n)}`);
    expect(n.rows).toBeGreaterThanOrEqual(5_000);
    expect(n.under).toBeGreaterThan(1_000);
    expect(n.capped).toBeGreaterThan(500);
  });
});
