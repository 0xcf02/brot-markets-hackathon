/**
 * Purpose: a pot's Clock record still missing as its epoch ends is alerted (Sprint 50, lane qs, the fix round: red team L6,
 *          diff audit L3): question 76's baseline is due in epoch E, and in the epoch's last tenth a keeper that has not
 *          recorded it (here a dry run, which sends nothing) raises `cake_grace_ending`, as a stake pool's record does,
 *          once. On LiteSVM with the binary. Fails at 295de9d2, where only a pool's record was warned of.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { expect, test } from "bun:test";

import { clockAt, E0, firstSlot, SLOTS_PER_EPOCH } from "../../../tests/brot/questions-clock-kit";
import { crossEpoch, EPOCH_SECS, openedClock } from "./kit/pot-ranges";

test("a Clock baseline not recorded in the last tenth of its epoch raises cake_grace_ending, once", async () => {
  const l = await openedClock(false);
  l.k.landing.dryRun = true;
  const start = l.s0 + EPOCH_SECS;
  crossEpoch(l.w, 1n, start); // epoch E starts: the baseline is due, and the dry run sends nothing
  await l.k.cycle();
  expect(l.k.alerts.filter((a) => a.startsWith("cake_grace_ending:"))).toEqual([]); // early in the epoch: no warning
  clockAt(l.w, { slot: firstSlot(E0 + 1n) + SLOTS_PER_EPOCH - 10n, epoch: E0 + 1n, unix: start + 150_000n, start });
  await l.k.cycle();
  await l.k.cycle();
  const warned = l.k.alerts.filter((a) => a.startsWith("cake_grace_ending:") && a.endsWith(":ending"));
  expect(warned.length).toBe(1); // once, not a line every run
}, 120_000);
