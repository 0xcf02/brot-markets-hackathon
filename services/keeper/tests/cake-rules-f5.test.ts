/**
 * Purpose: the keeper's reading of a pot's F5 Cakes, pure (Sprint 50, lane qs; moved out of cake-rules.test.ts): a level
 *          price has no baseline and its measure is due at the deadline; the Clock's baseline is due in epoch E and its
 *          measure in E + 1, each lapsing when its epoch is over.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Format, SubjectSource } from "@brot/sdk/read";

import { bit, cakeDecidable, missingRecords, poolEpochs } from "../src/cake-rules";
import { cake, D, G, windows } from "./kit/cake-fixture";

describe("F5's Cakes", () => {
  test("F5 on a price is a level: no baseline is missing, the measure is due at the deadline and never waits for one", () => {
    const c = cake({ sources: [SubjectSource.PythPrice], format: Format.Ranges });
    expect(missingRecords(c, D - 1n, 0n).map((m) => [m.what, m.window])).toEqual([[1, "later"]]);
    expect(missingRecords(c, D, 0n).map((m) => [m.what, m.window, m.at])).toEqual([[1, "due", D]]);
    expect(missingRecords(c, D + BigInt(G) + 1n, 0n).map((m) => m.window)).toEqual(["lapsed"]);
    // The same one-price Cake of another format still has its baseline, and its measure waits for it.
    expect(windows(cake({ sources: [SubjectSource.PythPrice] }), D, 0n)).toEqual(["lapsed", "later"]);
    expect(cakeDecidable(c, D + 10n, 0n)).toBe(false);
    expect(
      cakeDecidable(
        cake({ ...{ sources: [SubjectSource.PythPrice], format: Format.Ranges }, recorded: bit(0, 1) }),
        D + 10n,
        0n,
      ),
    ).toBe(true);
    expect(cakeDecidable(c, D + BigInt(G) + 1n, 0n)).toBe(true);
  });

  test("the Clock: the baseline due in E, the measure in E + 1, each lapsing when its epoch is over", () => {
    const c = cake({ sources: [SubjectSource.Clock], format: Format.Ranges }); // epochs 10 and 12 in this helper
    const rows = (epoch: bigint) => missingRecords(c, 0n, epoch).map((m) => [m.what, m.window, m.epoch, m.pool]);
    expect(rows(9n)).toEqual([
      [0, "later", 10n, undefined],
      [1, "later", 12n, undefined],
    ]);
    expect(rows(10n)).toEqual([
      [0, "due", 10n, undefined],
      [1, "later", 12n, undefined],
    ]);
    expect(rows(12n)).toEqual([
      [0, "lapsed", 10n, undefined],
      [1, "due", 12n, undefined],
    ]);
    expect(rows(13n).map((r) => r[1])).toEqual(["lapsed", "lapsed"]);
    expect(cakeDecidable(c, 0n, 10n)).toBe(false); // the baseline is due, not lapsed
    expect(cakeDecidable(c, 0n, 12n)).toBe(true); // a baseline nobody recorded: the program voids it as a missed window
    expect(
      cakeDecidable(
        cake({ ...{ sources: [SubjectSource.Clock], format: Format.Ranges }, recorded: bit(0, 0) }),
        0n,
        12n,
      ),
    ).toBe(false);
    expect(poolEpochs(c)).toBeNull(); // no pool to update
  });
});
