/**
 * Purpose: the SDK's two team readings (Sprint 23's scaffold review): `houseOpening`, the program's own "no creator
 *          share is due" rule, from the account's origin alone; and `openedByTeam`, decided off-chain from the creator
 *          against the team at the time of opening, so a team key's paid opening (`origin` `Paid` since Sprint 23,
 *          spec 1.0 §3.3 and §5.1) is the team's, as v1's `creator_is_team` said. Needs no binary.
 * Version: 0.0.1
 * Sprint:  23 (the scaffold's review round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { houseOpening, openedByTeam, Origin } from "@brot/sdk/read";

const [TEAM, OTHER] = ["11111111111111111111111111111112", "11111111111111111111111111111113"] as Address[];

describe("the team's openings", () => {
  test("a house opening is the team's whatever the team; a paid one only when its creator is on it", () => {
    const house = { origin: Origin.House, creator: TEAM };
    const paidByTeam = { origin: Origin.Paid, creator: TEAM };
    const paidByOther = { origin: Origin.Paid, creator: OTHER };
    expect([house, paidByTeam, paidByOther].map((c) => openedByTeam(c, [TEAM]))).toEqual([true, true, false]);
    expect([house, paidByTeam, paidByOther].map((c) => openedByTeam(c, []))).toEqual([true, false, false]);
    expect(openedByTeam({ origin: Origin.Credit, creator: OTHER }, [TEAM, OTHER])).toBe(true);
  });

  test("houseOpening reads the origin alone: a team key's paid opening owes a share of 0, not a house's refusal", () => {
    expect([Origin.Paid, Origin.Credit, Origin.House].map((origin) => houseOpening({ origin }))).toEqual([
      false,
      false,
      true,
    ]);
  });
});
