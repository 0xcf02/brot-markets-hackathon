/**
 * Purpose: what an open race costs the free RPC plan (Sprint 51, lane qs; the plan's budget is about 13,600 credits a day for
 *          everything): the touch scan makes NO RPC call of its own. A race is walked minute by minute as a keeper runs each
 *          cycle (one run a minute here, a fake RPC that has no read method at all, so any read would throw): each minute is one
 *          request to Pyth's service (not the RPC), a minute with no touch simulates and sends nothing, and an idle devnet with
 *          no race reads and asks for nothing. The cycle's one batched read of the pots (Sprint 50, 1,440 a day at a cycle of a
 *          minute) is the only RPC read an open race adds, and is counted in `pot-read.test.ts`; a touch costs its proof's
 *          posting and its record (about five transactions), once.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { touchTasks } from "../src/race-duty";
import { DEADLINE, hermesOf, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;

describe("an open race and the RPC's credits", () => {
  test("a race with no touch, run every minute from its opening to its deadline, reads nothing from the chain", async () => {
    const { client, asked } = hermesOf(() => 1n);
    const t = await taskOf(race(), OPEN, client);
    for (let now = OPEN; now <= DEADLINE + 3_000n; now += M) {
      (t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = now + 10n;
      await touchTasks(t.task);
    }
    expect(asked.length).toBe(Number((DEADLINE - OPEN) / M) + 1); // one request a minute to Pyth's service, once each
    expect(new Set(asked.map(String)).size).toBe(asked.length);
    expect([t.fake.simulated.length, t.fake.sent.length, t.posted.length]).toEqual([0, 0, 0]);
  });

  test("a race that is not open, a closed book and an idle keeper ask for nothing", async () => {
    const quiet = hermesOf(() => 1n);
    const closed = await taskOf(race({ bookClosesAt: OPEN }), OPEN + 600n, quiet.client);
    await touchTasks(closed.task);
    expect(quiet.asked).toEqual([]);
  });
});
