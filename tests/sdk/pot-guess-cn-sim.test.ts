/**
 * Purpose: the SDK's ONE claim (`rightGuessRadius`, rule CN) replays the program's own simulation fixture (Sprint 53's fix round, coordinator M3,
 *          red team L6): `tests/vectors/guess-cn-sim.csv` holds 2,000 seeded pots (`measured;countMin;guess:amount:weighted|...,winners`), the winners
 *          being how many entries the simulation's rule CN puts in the band, which the program's pass confirms (`pot_guess_sim.rs`). The entries
 *          within the radius the SDK claims must be that number, pot by pot: the only oracle of this function that no lane qw code wrote. Every pot has
 *          at least two wallets at the minimum (below that the program counts every wallet, which the simulation has no counterpart of). Needs no
 *          binary. Filter: `bun test tests/ -t "the claim replays the simulation"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { guessCounting, rightGuessRadius } from "@brot/sdk/read";

const ROWS = readFileSync(new URL("../vectors/guess-cn-sim.csv", import.meta.url), "utf8")
  .trim()
  .split("\n");

describe("the claim replays the simulation", () => {
  test("2,000 seeded pots: the entries within the claimed radius are the simulation's winners", () => {
    expect(ROWS).toHaveLength(2_000);
    let bad = 0;
    let withDust = 0;
    for (const line of ROWS) {
      const [head, winners] = [line.slice(0, line.lastIndexOf(",")), Number(line.slice(line.lastIndexOf(",") + 1))];
      const [measured, min, list] = head.split(";") as [string, string, string];
      const entries = list.split("|").map((r) => {
        const [guess, amount] = r.split(":");
        return { guess: BigInt(guess!), amount: BigInt(amount!) };
      });
      const countMin = BigInt(min);
      const radius = rightGuessRadius(entries, BigInt(measured), countMin);
      const within = entries.filter((e) => {
        const d = e.guess > BigInt(measured) ? e.guess - BigInt(measured) : BigInt(measured) - e.guess;
        return d <= radius;
      }).length;
      if (within !== winners) bad++;
      // The fixture's own rule: at least two wallets at the minimum, so the floor never applies; and some pots hold dust wallets.
      expect(guessCounting(entries, countMin).filter(Boolean).length).toBeGreaterThanOrEqual(2);
      if (entries.some((e) => e.amount < countMin)) withDust++;
    }
    expect(bad).toBe(0);
    expect(withDust).toBeGreaterThan(0);
  });
});
