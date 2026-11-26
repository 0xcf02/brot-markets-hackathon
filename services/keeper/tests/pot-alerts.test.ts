/**
 * Purpose: what the keeper says and plans for a pot's money (Sprint 50, lane qs, the fix round: diff audit M3 and L5, red
 *          team L1), on pots as their accounts hold them: a creator's own prize whose pot part is zero but whose Brot part
 *          is not is settled before the close, as the program holds it (`prizes_open`); a step the program refuses for a
 *          money invariant raises `settle_invariant` at once, not 26 hours later as `pot_step_spent`; a pot whose own
 *          read keeps failing is alerted once its tries are spent. Each fails at 295de9d2.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { BROT_ERROR_CODES, Status } from "@brot/sdk/read";

import { createCakeMemory, TASK_BUDGET } from "../src/cake-memory";
import { potDuties } from "../src/pot-duty";
import { planPot } from "../src/pot-plan";
import { CHAIN, fakeChain, inReview, pot } from "./kit/pot-fake";

describe("the creator's own prize", () => {
  test("a pot part of zero and a Brot part above it is settled before the close", () => {
    const settled = { status: Status.Settled, entriesSettled: 1, feeCollected: 1, currency: 0 };
    const at = pot(0, { ...settled, creatorPrizeLamports: 0n, creatorPrizeBrot: 7n });
    expect(planPot(at, null, CHAIN).map((s) => s.kind)).toEqual(["sponsorPrize"]);
    const paid = pot(0, { ...settled, creatorPrizeLamports: 0n, creatorPrizeBrot: 7n, prizesSettled: 0b1000 });
    expect(planPot(paid, null, CHAIN).map((s) => s.kind)).toEqual(["close"]);
  });
});

describe("alerts of a pot's steps", () => {
  for (const [name, code, alert] of [
    ["EscrowRentUnavailable", 6271, "escrow_rent_low:fee_vault"],
    ["PotNotFinal", 6352, null],
  ] as const)
    test(`${name} is the program's wait: a back-off, never a spent step, ${alert ? "and the fee vault alert" : "no alert"}`, async () => {
      const at = inReview(3);
      const chain = await fakeChain({ entries: new Map(), refuse: code });
      const alerts: string[] = [];
      let ms = 1_000_000;
      const memory = createCakeMemory();
      const deps = {
        ...{ memory, log: () => {}, nowMs: () => ms },
        alerter: { alert: (kind: string, k: string) => alerts.push(`${kind}:${k}`) > 0 },
      };
      for (let i = 0; i < TASK_BUDGET + 2; i++) {
        ms += 7 * 3_600_000;
        await potDuties(deps as never, chain.landing, { pots: [at], chain: CHAIN } as never);
      }
      expect(alerts.filter((a) => a.startsWith("pot_step_spent"))).toEqual([]);
      expect([...new Set(alerts)]).toEqual(alert ? [alert] : []);
    });

  test("an InvariantViolated refusal raises settle_invariant at once, once per pot", async () => {
    const at = inReview(1);
    const chain = await fakeChain({ entries: new Map(), refuse: BROT_ERROR_CODES.InvariantViolated });
    const alerts: string[] = [];
    let ms = 1_000_000;
    const deps = {
      ...{ memory: createCakeMemory(), log: () => {}, nowMs: () => ms },
      alerter: { alert: (kind: string, key: string) => alerts.push(`${kind}:${key}`) > 0 },
    };
    const view = { pots: [at], chain: CHAIN } as never;
    await potDuties(deps as never, chain.landing, view);
    ms += 3_600_000;
    await potDuties(deps as never, chain.landing, view);
    expect(alerts).toEqual([`settle_invariant:${at.address}`]);
  });

  test("a pot whose own read keeps failing is alerted when its tries are spent", async () => {
    const at = pot(2); // settling, one entry to list
    const chain = await fakeChain({ entries: new Map(), failList: true });
    const alerts: string[] = [];
    let ms = 1_000_000;
    const memory = createCakeMemory();
    const deps = {
      ...{ memory, log: () => {}, nowMs: () => ms },
      alerter: { alert: (kind: string, key: string) => alerts.push(`${kind}:${key}`) > 0 },
    };
    // Listing the pot's entries fails every time: each run is one failed try of the pot itself.
    for (let i = 0; i < TASK_BUDGET; i++) {
      ms += 7 * 3_600_000; // past every back-off
      await potDuties(deps as never, chain.landing, { pots: [at], chain: CHAIN } as never);
    }
    expect(alerts).toEqual([`pot_read_failed:${at.address}`]);
  });
});
