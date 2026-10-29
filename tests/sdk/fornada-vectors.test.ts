/**
 * Purpose: X0.3, the TypeScript half, fifth file: every vector of tests/vectors/fornada-vectors.csv
 *          (programs/brot-markets/tests/math_vectors_fornada.rs: a ticket's combination, the winning stake, the
 *          settlement, one ticket's payout and, since the review round, the stake ceiling rounded down) is replayed
 *          through the SDK, refusals included, with no mismatch.
 * Version: 0.1.1
 * Sprint:  30 (the Fornada)
 */
import { describe, test } from "bun:test";

import {
  comboOf,
  fornadaSettle,
  FornadaOutcome,
  ticketEligible,
  ticketPayout,
  usdLamportsFloor,
  winningStake,
} from "@brot/sdk/read";

import { attempt, replayFile, show } from "./vectors";

const outcomeOf = (name: string) => FornadaOutcome[name as keyof typeof FornadaOutcome];

function replay(kind: string, inputs: string[]): string {
  const big = (i: number) => BigInt(inputs[i]);
  const num = (i: number) => Number(inputs[i]);
  switch (kind) {
    case "fornada_combo":
      return String(comboOf(inputs.slice(1).map(Number), num(0)));
    case "fornada_winning":
      return show(attempt(() => winningStake(inputs.slice(3).map(BigInt), num(0), num(1), num(2))));
    case "fornada_settle": {
      const input = {
        stakes: big(0),
        rolloverIn: big(1),
        winning: big(2),
        allVoid: inputs[3] === "1",
        feeBps: num(4),
        houseShareBps: num(5),
        rolloverCap: big(6),
      };
      return show(
        attempt(() => fornadaSettle(input)),
        (s) => {
          const name = FornadaOutcome[s.outcome as FornadaOutcome];
          return `${name};${s.fee};${s.houseShare};${s.payoutPool};${s.payoutBase};${s.rolloverOut}`;
        },
      );
    }
    case "fornada_ticket": {
      const eligible = ticketEligible(outcomeOf(inputs[0]), num(1), num(2), num(3), num(4));
      return show(
        attempt(() => ticketPayout(big(5), eligible, big(6), big(7))),
        (v) => `${eligible ? 1 : 0};${v}`,
      );
    }
    case "fornada_ceiling":
      return show(attempt(() => usdLamportsFloor(big(0), big(1), num(2))));
    default:
      return `no replay for kind ${kind}`;
  }
}

describe("X0.3: the Fornada vectors, replayed by the SDK", () => {
  test("tests/vectors/fornada-vectors.csv: every row, refusals included", () => {
    replayFile("tests/vectors/fornada-vectors.csv", replay);
  });
});
