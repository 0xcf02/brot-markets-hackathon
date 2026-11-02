/**
 * Purpose: the lists' client bucket fits a person's browsing (Sprint 36 fix lane s36f2; the Phase 4 re-run, where one
 *          list every 2 s with five at once refused a baker's voucher list): a campaign page reads two lists (its added
 *          prizes and the wallet's vouchers), so five pages opened at once take ten tokens and then one page every 2 s
 *          keeps going, while an eleventh list at once is still refused and one client never spends the shared bucket.
 *          Filter: `bun test services/rpc -t "list gate"`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f2
 */
import { describe, expect, test } from "bun:test";

import { createListGate, LIST_GLOBAL, LIST_PER_CLIENT } from "../src/list-gate";

const LISTS_PER_PAGE = 2;

describe("list gate", () => {
  test("five campaign pages at once, then one page every 2 s, all pass for one person", () => {
    const clock = { now: 1_800_000_000_000 };
    const gate = createListGate(() => clock.now);
    const taken: boolean[] = [];
    for (let page = 0; page < 5; page++) for (let i = 0; i < LISTS_PER_PAGE; i++) taken.push(gate.take("baker"));
    for (let page = 0; page < 30; page++) {
      clock.now += 2_000;
      for (let i = 0; i < LISTS_PER_PAGE; i++) taken.push(gate.take("baker"));
    }
    expect(taken.every(Boolean)).toBe(true);
  });

  test("an eleventh list at once is refused, and the next second earns one back", () => {
    const clock = { now: 1_800_000_000_000 };
    const gate = createListGate(() => clock.now);
    const taken = Array.from({ length: LIST_PER_CLIENT.burst + 1 }, () => gate.take("baker"));
    expect(taken.filter(Boolean)).toHaveLength(10);
    expect(taken.at(-1)).toBe(false);
    clock.now += 1_000;
    expect(gate.take("baker")).toBe(true);
    expect(gate.take("baker")).toBe(false);
  });

  test("the client's bucket stays well under the shared one, so one client never empties it", () => {
    expect(LIST_PER_CLIENT.burst * 3).toBeLessThanOrEqual(LIST_GLOBAL.burst);
    expect(LIST_PER_CLIENT.ratePerSecond * 10).toBeLessThanOrEqual(LIST_GLOBAL.ratePerSecond);
  });
});
