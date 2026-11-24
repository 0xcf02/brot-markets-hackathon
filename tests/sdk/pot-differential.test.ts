/**
 * Purpose: section 15's differential test of the SDK's pot snapshot (packages/sdk/src/read/math/pot-snapshot.ts,
 *          QUESTION-FORMATS-SPEC 1.0.4 sections 7.2 and 15) against today's two-sided snapshot vectors
 *          (tests/vectors/snapshot-vectors.csv and snapshot-vectors-tiers.csv, the Rust's own): two answers, every weight
 *          at 10,000, settle every row exactly as today's `snapshot` (refusals included) with the cap at 100%, and with
 *          the cap at 5% every row whose fee it does not bind; at the pot's own rates (10%, capped at 5%) every row whose
 *          10% fee stays under the cap settles as today's SDK `snapshot` (itself replayed to the lamport against the
 *          Rust), and every Split above it takes the capped fee. A row whose early and late money together pass u64
 *          cannot be a pot's book and is counted apart. Needs no binary. Filter: `bun test tests/ -t "the pot's
 *          differential"`.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";

describe("the pot's differential test", () => {
  test("the differential test: two answers at full weight settle today's snapshot vectors", () => {
    const mode = { Split: R.PotSettleMode.Split, OneSided: R.PotSettleMode.OneSided, Refund: R.PotSettleMode.Refund };
    let rows = 0;
    let capBound = 0;
    let skipped = 0;
    let lowerOrEqual = 0;
    let capped = 0;
    for (const file of ["tests/vectors/snapshot-vectors.csv", "tests/vectors/snapshot-vectors-tiers.csv"]) {
      for (const line of readFileSync(file, "utf8").trim().split("\n").slice(1)) {
        if (!line.startsWith("snapshot,")) continue;
        const [, inputs, expected] = line.split(",");
        const i = inputs!.split(";");
        const [yes, no, lateYes, lateNo] = [1, 2, 3, 4].map((k) => BigInt(i[k]!));
        const pool = [yes! + lateYes!, no! + lateNo!];
        // A pot's book holds an answer's early and late money together (section 4.2): a row past u64 cannot be one.
        if (pool.some((x) => x > R.U64_MAX)) {
          skipped += 1;
          continue;
        }
        const verdict: R.PotVerdict = i[0]!.startsWith("Void")
          ? { kind: "Void", voidClass: i[0] === "VoidHouse" ? "HouseFailure" : "OutsideCause" }
          : { kind: "Answers", winners: i[0] === "Yes" ? 0b01 : 0b10 };
        const input = (cap: number): R.PotSnapshotInput => ({
          verdict,
          answers: 2,
          books: {
            pool,
            late: [lateYes!, lateNo!],
            turbo: [0n, 0n],
            lateTurbo: [0n, 0n],
            weighted: [yes!, no!],
            weightedTurbo: [0n, 0n],
          },
          prize: BigInt(i[5]!),
          openingFee: BigInt(i[6]!),
          sponsorPrize: BigInt(i[7]!),
          feeBps: Number(i[8]),
          feeCapBps: cap,
          oneSidedFeeBps: Number(i[9]),
          creatorShareBps: Number(i[10]),
          turboFeeBps: 0,
          creatorIsTeam: i[11] === "true",
        });
        const show = (s: R.PotSnapshotOf) =>
          [
            Object.entries(mode).find(([, m]) => m === s.mode)![0],
            s.earlyRight,
            s.earlyWrong,
            s.late,
            s.fee,
            s.share,
            s.shareFromFee,
            s.fromPot,
            s.distributable,
            s.brotKeeps,
            s.toOpener,
          ].join(";");
        const run = (cap: number) => {
          try {
            return show(R.potSnapshot(input(cap)));
          } catch (error) {
            if (error instanceof R.BrotRefusal) return `ERR:${error.errorName}`;
            throw error;
          }
        };
        expect([line, run(10_000)]).toEqual([line, expected]);
        // At a 5% cap, a row is today's whenever its fee stays under the cap.
        const fee = expected!.startsWith("Split") ? BigInt(expected!.split(";")[4]!) : null;
        const cap = ((yes! + no!) * 500n) / 10_000n;
        if (fee !== null && fee <= cap) expect([line, run(500)]).toEqual([line, expected]);
        else if (fee !== null) capBound += 1;
        // Section 15's own differential, at the pot's rates (10%, capped at 5%): L ≤ V settles as today's `snapshot`
        // (the SDK's, replayed to the lamport against the Rust vectors); L > V takes the capped fee.
        const today = (() => {
          try {
            return R.snapshot({
              verdict: verdict.kind === "Void" ? verdict : { kind: verdict.winners === 0b01 ? "Yes" : "No" },
              yesTotal: yes!,
              noTotal: no!,
              lateYes: lateYes!,
              lateNo: lateNo!,
              prize: BigInt(i[5]!),
              openingFee: BigInt(i[6]!),
              sponsorPrize: BigInt(i[7]!),
              feeBps: 1_000,
              oneSidedFeeBps: Number(i[9]),
              creatorShareBps: Number(i[10]),
              creatorIsTeam: i[11] === "true",
            });
          } catch (error) {
            if (error instanceof R.BrotRefusal) return null;
            throw error;
          }
        })();
        const pot = (() => {
          try {
            return R.potSnapshot({ ...input(500), feeBps: 1_000 });
          } catch (error) {
            if (error instanceof R.BrotRefusal) return null;
            throw error;
          }
        })();
        if (today && pot && verdict.kind === "Answers") {
          const [v, l] = verdict.winners === 0b01 ? [yes!, no!] : [no!, yes!];
          // "L ≤ V" in reals; in integers, the 10% fee rounded up against the 5% cap rounded down.
          const capFee = ((v + l) * 500n) / 10_000n;
          if ((l * 1_000n + 9_999n) / 10_000n <= capFee) {
            const mode = R.SettleMode[today.mode] as keyof typeof R.PotSettleMode;
            const got = [R.PotSettleMode[pot.mode], pot.fee, pot.share, pot.fromPot, pot.distributable, pot.brotKeeps];
            const want = [
              mode,
              today.feeTotal,
              today.creatorShare,
              today.fromPot,
              today.distributable,
              today.brotKeeps,
            ];
            expect([line, ...got]).toEqual([line, ...want]);
            lowerOrEqual += 1;
          } else if (pot.mode === R.PotSettleMode.Split) {
            expect([line, pot.fee]).toEqual([line, capFee]);
            capped += 1;
          }
        }
        rows += 1;
      }
    }
    console.log(
      `pot differential: ${rows} snapshot rows at a 100% cap, ${capBound} with the 5% cap binding, ${skipped} past u64;` +
        ` at 10% capped at 5%: ${lowerOrEqual} with L ≤ V as today's, ${capped} splits at the capped fee`,
    );
    expect(rows).toBeGreaterThanOrEqual(6_000);
    expect(lowerOrEqual).toBeGreaterThan(1_000);
    expect(capped).toBeGreaterThan(1_000);
  });
});
