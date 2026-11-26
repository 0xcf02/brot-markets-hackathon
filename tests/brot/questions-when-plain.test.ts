/**
 * Purpose: the fix round's C1 on F9 (Sprint 51): a plain price record (`cake_record` `what` 0 and 1) is refused on every F9
 *          Cake, on a slot's period (question 90) and on the day an epoch starts (question 93, whose stray baseline bit the
 *          epoch question never had a use for), so nothing but the Clock's own crossing sets what F9 reads. Needs the SBF
 *          build. Filter: `bun test tests/ -t "when plain"`.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { describe, expect, test } from "bun:test";

import { cakeRecordIx } from "./questions-cake-flow";
import { onGrid } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { clockAt, E0, S0 } from "./questions-clock-kit";
import { ask, openPot, PotFormat, potWorld } from "./questions-pot-kit";
import { setMainnetEpochSchedule } from "./readers";
import { expectError, expectOk, now, send } from "./setup";

const DAY = 86_400n;

describe("when plain", () => {
  for (const epoch of [false, true]) {
    test(`${epoch ? "the day an epoch starts (93)" : "a slot's period (90)"}: what 0 and 1 are refused and nothing is recorded`, async () => {
      const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.When), sources: 1 << 4 });
      setMainnetEpochSchedule(w.client);
      const t = now(w.client);
      clockAt(w, { slot: S0, epoch: E0, unix: t, start: t - 40_000n });
      const bounds = [t + DAY, t + 2n * DAY];
      const a = ask(w, {
        clock: true,
        format: PotFormat.When,
        answerCount: bounds.length + 2,
        values: [...bounds, ...Array<bigint>(5).fill(0n), epoch ? 0n : S0 + 300_000n],
        ...(epoch ? { epochStart: E0 + 1n } : {}),
        marks: [{ field: epoch ? 1 : 0 }],
        deadlineAt: onGrid(t + 3n * DAY),
      });
      const at = await openPot(w, a);
      expectOk(at.sent);
      for (const what of [0, 1]) {
        expectError(await send(w, [cakeRecordIx(at.cake, at.pot, what, 0b1, [])]), "BadInstructionData");
      }
      const cake = readCake(w, at.cake);
      expect([cake.recorded, cake.info_at]).toEqual([0, 0n]);
    });
  }
});
