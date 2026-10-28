/**
 * Purpose: X0.3, the TypeScript half, fourth file: every vector of tests/vectors/usdc-vectors.csv
 *          (programs/brot-markets/tests/math_vectors_usdc.rs: whole US$ in USDC units, a USDC join's US$ value, and a
 *          creator share split between the creator and its co-creator) is replayed through the SDK, refusals included,
 *          with no mismatch.
 * Version: 0.0.1
 * Sprint:  29 (USDC and co-creators)
 */
import { describe, test } from "bun:test";

import { splitShare, usdcUsdMicros, usdUnits } from "@brot/sdk/read";

import { attempt, replayFile, show } from "./vectors";

function replay(kind: string, inputs: string[]): string {
  const big = (i: number) => BigInt(inputs[i]);
  switch (kind) {
    case "usd_units":
      return show(attempt(() => usdUnits(big(0))));
    case "usdc_usd_micros":
      return String(usdcUsdMicros(big(0)));
    case "co_split":
      return show(
        attempt(() => splitShare(big(0), Number(inputs[1]))),
        (s: { creator: bigint; coCreator: bigint }) => `${s.creator};${s.coCreator}`,
      );
    default:
      return `no replay for kind ${kind}`;
  }
}

describe("X0.3: the USDC vectors, replayed by the SDK", () => {
  test("tests/vectors/usdc-vectors.csv: every row, refusals included", () => {
    replayFile("tests/vectors/usdc-vectors.csv", replay);
  });
});
