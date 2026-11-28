/**
 * Purpose: the claim's reads carry the cycle's slot at EVERY call site that makes one (Sprint 53's fix round, differential L7): `cake-duty.ts` and `cake-resolve.ts`
 *          (the resolution's claim) and `pot-duty.ts` and `pot-round.ts` (the recount's claim) hand `view.contextSlot` down to `readClaimFacts`, which asks both reads
 *          `minContextSlot`, so a node behind the cycle's head batch can never give an older answer. The unit tests of the readers (s53-keeper-edges.test.ts) pass the slot
 *          in by hand, so no test broke when a link of the chain was cut; here the keeper runs on LiteSVM with the binary and the claim's `getProgramAccounts` (the entries'
 *          listing, `confirmed`, naming the pot) is caught: the resolution's, with the keeper resolving; the recount's, with another wallet resolving first with a wrong radius.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";

import { cakeResolveIx } from "../../../tests/brot/questions-cake-flow";
import { readPot } from "../../../tests/brot/questions-pot-kit";
import { expectOk, send, setTime } from "../../../tests/brot/setup";
import { guessPot, world } from "./kit/day-kit";

/** Every `getProgramAccounts` the keeper asks at `confirmed` with a `minContextSlot` (the claim's: no other read of the pots' passes asks it). */
function watchClaimReads(k: Awaited<ReturnType<typeof world>>["k"]) {
  const slots: unknown[] = [];
  k.chain.answer("getProgramAccounts", (params: unknown[]) => {
    const o = params[1] as { commitment?: string; minContextSlot?: unknown } | undefined;
    if (o?.commitment === "confirmed" && o.minContextSlot !== undefined) slots.push(o.minContextSlot);
    return undefined;
  });
  return slots;
}

describe("the claim's reads carry the cycle's slot", () => {
  test("the resolution's claim (cake-duty.ts, cake-resolve.ts): the keeper resolves, and its claim read asks the slot of the head batch", async () => {
    const { w, k } = await world();
    const at = await guessPot(w, 5, 10_000n);
    const slots = watchClaimReads(k);
    setTime(w.client, BigInt(readPot(w, at.pot).deadline_at) + 30n);
    await k.cycle(); // the measure
    expect(slots).toEqual([]); // nothing to claim yet
    const resolved = (await k.cycle()).report.resolved;
    expect(resolved).toBe(1);
    expect(slots.length).toBe(1);
    expect(typeof slots[0]).toBe("bigint");
    expect(slots[0] as bigint).toBeGreaterThan(0n);
  }, 300_000);

  test("the recount's claim (pot-duty.ts, pot-round.ts): another wallet resolved first with a wrong radius, and the keeper's claim read for its recount asks the slot", async () => {
    const { w, k } = await world();
    const at = await guessPot(w, 5, 10_000n);
    setTime(w.client, BigInt(readPot(w, at.pot).deadline_at) + 30n);
    await k.cycle(); // the measure
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 40n * 100_000_000n)]));
    const slots = watchClaimReads(k);
    setTime(w.client, BigInt(readPot(w, at.pot).review_ends_at) + 1n);
    for (let i = 0; i < 6; i++) {
      await k.cycle();
      w.client.svm.expireBlockhash();
    }
    expect(slots.length).toBeGreaterThanOrEqual(1);
    expect(slots.every((s) => typeof s === "bigint" && s > 0n)).toBe(true);
  }, 300_000);
});
