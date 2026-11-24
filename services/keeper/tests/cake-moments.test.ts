/**
 * Purpose: one price record's build error stays that record's (Sprint 48's fix round, coordinator L1; ORCH 2026-11-24,
 *          27: one Cake's error never skips the others), on a fake landing: two moments, the earlier one's Cake not at
 *          `["cake", owner]` (the SDK's builder refuses it), the later one's at its owner's address. The refused record
 *          is a failed try with its back-off; the run goes on and records the later moment.
 * Version: 0.1.0
 * Sprint:  48 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { cakeAddress } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { recordMoments, type Moment } from "../src/cake-moments";
import { proofKey } from "../src/cake-price";
import { KEY } from "./kit/accounts";
import { fakeLanding } from "./kit/fake-landing";

const GRACE = 86_400n;

describe("a price record's build error", () => {
  test("is that record's failed try: the run goes on to the next moment's record", async () => {
    const fake = fakeLanding();
    const memory = createCakeMemory();
    const [stray, owner] = [KEY(9), KEY(21)];
    const good = await cakeAddress(owner);
    const moment = (at: bigint, cake: string, item: string): Moment => ({
      ...{ at, lastAt: at + GRACE, grace: GRACE },
      items: [{ cake: cake as never, owner: item as never, subject: 0, what: 0, feed: "aa" }],
    });
    const moments = new Map([
      [100n, moment(100n, stray, KEY(20))],
      [200n, moment(200n, good, owner)],
    ]);
    const report = { cakes: 0, recorded: 0, resolved: 0, poolsUpdated: 0, failed: 0 };
    const logs: string[] = [];
    const deps = {
      memory,
      alerter: null,
      price: {} as never,
      log: (_: string, fields: Record<string, unknown>) => void logs.push(String(fields.detail)),
      postProofs: async (_: unknown, store: typeof memory, at: bigint, feeds: string[]) => {
        for (const feed of feeds) store.proofs.set(proofKey(feed, at), KEY(10));
        return { unproven: [], failed: null, wouldSend: false };
      },
    };
    const run = { deps, landing: await fake.landing(), nowMs: 0, report, alert: () => {} };
    const recorded = await recordMoments({ ...run, now: 300n, inBudget: () => true } as never, moments);
    expect([recorded, report.failed, fake.sent.length]).toEqual([1, 1, 1]);
    expect(logs[0]).toContain("is not owner");
    expect(memory.mayTry(`price:${stray}:0:0`, 0)).toBe(false);
  });
});
