/**
 * Purpose: which house openings the schedule expects (Sprint 33's fix round 2; src/house-expected.ts): only one whose
 *          every term matches a due period (the kind, direction, feed, metric account, target, epoch and deadline), and
 *          only the first of each item's period; through the team-opening rule, a second opening of the same period by
 *          the house opener raises `team_key_opening`, as a leaked key would. Pure.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round 2)
 */
import { describe, expect, test } from "bun:test";
import { Direction, ReaderKind } from "@brot/sdk/read";

import { scheduledBy } from "../src/house-expected";
import { DEFAULT_THRESHOLDS, teamOpenings } from "../src/watch-rules";
import { at, configWith, KEY } from "./kit/accounts";
import { houseFit, houseSchedule } from "./kit/house-fit";

const NOW = 1_800_000_000n;
const OPENER = KEY(7);
const expected = scheduledBy(houseSchedule(NOW));

describe("the house openings the schedule expects", () => {
  test("every term must match: kind, direction, feed, metric account, target, epoch, deadline", () => {
    const fit = houseFit(NOW, OPENER);
    expect([...expected([at(10, fit)])]).toEqual([KEY(10)]);
    const off = [
      { kind: ReaderKind.SupplyAtMost },
      { direction: Direction.Below },
      { feedId: new Uint8Array(32).fill(1) },
      { metricAccount: KEY(6) },
      { target: 2n },
      { epoch: 1n },
      { deadlineAt: fit.deadlineAt! + 1n },
    ];
    for (const change of off) expect(expected([at(11, { ...fit, ...change })]).size).toBe(0);
  });

  test("one opening per item and period: a second one raises the team opening alert", () => {
    const first = at(12, houseFit(NOW, OPENER, 40n));
    const second = at(13, houseFit(NOW, OPENER, 20n));
    expect([...expected([second, first])]).toEqual([KEY(12)]);
    const config = configWith(
      { roles: { creditsAuthority: KEY(0), houseOpener: OPENER, voucherAuthority: KEY(0) } },
      { maxOpenCampaigns: 1_000, maxPriceAge: 120 },
    );
    const found = teamOpenings([first, second], NOW, DEFAULT_THRESHOLDS, config, expected);
    expect(found.map((f) => [f.kind, f.key])).toEqual([["team_key_opening", KEY(13)]]);
  });
});
