/**
 * Purpose: X0.3, the TypeScript half, third file: every vector of tests/vectors/turbo-vectors.csv
 *          (programs/brot-markets/tests/math_vectors_turbo.rs: a join's Turbo surcharge, and the Turbo snapshot with
 *          what one entry's Turbo returns under each settle mode, late Turbo included) is replayed through the SDK,
 *          refusals included, with no mismatch.
 * Version: 0.0.1
 * Sprint:  28 (the Turbo pool)
 */
import { describe, test } from "bun:test";

import { entryTurbo, SettleMode, Side, turboSnapshot, turboSurcharge } from "@brot/sdk/read";

import { attempt, replayFile, show } from "./vectors";

const modeOf = (name: string) => SettleMode[name as keyof typeof SettleMode];

function replay(kind: string, inputs: string[]): string {
  const big = (i: number) => BigInt(inputs[i]);
  const num = (i: number) => Number(inputs[i]);
  switch (kind) {
    case "turbo_surcharge":
      return show(attempt(() => turboSurcharge(big(0), num(1))));
    case "turbo_entry": {
      const mode = modeOf(inputs[0]);
      const winning = inputs[1] === "Yes" ? Side.Yes : Side.No;
      const snap = attempt(() => turboSnapshot(mode, big(2), big(3), num(4)));
      if (!snap.ok) return show(snap);
      const entry = { yes: big(5), no: big(6), lateYes: big(7), lateNo: big(8) };
      const paid = show(attempt(() => entryTurbo(mode, winning, snap.value, entry)));
      return `${snap.value.fee};${snap.value.distributable};${paid}`;
    }
    default:
      return `no replay for kind ${kind}`;
  }
}

describe("X0.3: the Turbo vectors, replayed by the SDK", () => {
  test("tests/vectors/turbo-vectors.csv: every row, refusals included", () => {
    replayFile("tests/vectors/turbo-vectors.csv", replay);
  });
});
