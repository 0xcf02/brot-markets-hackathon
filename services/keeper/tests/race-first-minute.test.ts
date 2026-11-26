/**
 * Purpose: a race's scan starts at the first whole minute at or after its Cake's creation (Sprint 51 fix round, lane qs; lane qp's
 *          interface, `record_touch::first_minute`): `opens_at` is the creation floored to its minute, so a pot created mid-minute
 *          has no valid touch in its opening minute, and the keeper never asks the service for one. Pure.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";

import { firstMinute, reached, scanSpan } from "../src/race-rules";
import { OPEN, race } from "./kit/race-fixture";

describe("the first minute a touch may be proved for", () => {
  test("a Cake created on its minute starts there; one created mid-minute, one minute later", () => {
    const on = race();
    expect(firstMinute(on)).toBe(OPEN);
    const mid = race();
    (mid as { createdAt: bigint }).createdAt = OPEN + 30n;
    expect(firstMinute(mid)).toBe(OPEN + 60n);
    expect(scanSpan(mid, OPEN + 600n, 5n, null)?.from).toBe(OPEN + 60n);
    expect(scanSpan(on, OPEN + 600n, 5n, null)?.from).toBe(OPEN);
  });

  test("a percent race whose baseline is zero or below is never touched (the program voids it)", () => {
    const c = race({ fields: [1], targets: [1_000n], baselines: [0], baseline: 0n });
    expect(reached(c, 0, 1_000_000n)).toBe(false);
  });
});
