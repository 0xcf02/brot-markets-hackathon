/**
 * Purpose: brot-rpc's daily budget counts what the provider bills. Measured on Helius's dashboard on 2026-11-18, that
 *          is 1 credit a call on the one devnet key, getProgramAccounts included, so `RELAY_DAILY_BUDGET` is in real
 *          credits. A method's weight still measures one client's share (the buckets and the daily caps), not the
 *          budget.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, 2026-11-18)
 */
import { describe, expect, test } from "bun:test";

import { REFUSED, UPSTREAM_CREDITS } from "../src/relay";
import { ADDR, setup } from "./kit";

describe("brot-rpc's daily budget in billed credits", () => {
  test("a call of weight 5 spends 1 credit of the budget", async () => {
    expect(UPSTREAM_CREDITS).toBe(1);
    // 10 credits; reads stop at nine, a tenth is kept for signing.
    const r = setup({ env: { RELAY_DAILY_BUDGET: "10" }, answer: () => ({ result: [] }) });
    for (let i = 0; i < 9; i++) {
      const read = await r.call("getSignaturesForAddress", [ADDR, { limit: 1 + i }]);
      expect(read.status).toBe(200);
    }
    const spent = await r.call("getSignaturesForAddress", [ADDR, { limit: 20 }]);
    expect([spent.status, spent.json.error.code]).toEqual([503, REFUSED.budget]);
    expect(r.calls.length).toBe(9);
  });
});
