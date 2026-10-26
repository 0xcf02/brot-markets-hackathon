/**
 * Purpose: the replay guard's bounded retries (Sprint 31's fourth fix round, the red team's liveness finding), no
 *          cluster: a stranger's dust transaction whose read fails twice (a 429) is read on the third attempt and the
 *          plan goes on, after two doubling waits; one the node never returns refuses the plan once the attempts run
 *          out, naming its signature, never skipped.
 * Version: 0.1.0 (the fourth fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { describe, expect, test } from "bun:test";
import type { SolanaRpc } from "@brot/sdk/read";

import { checkPlan } from "../src/payouts/plan-check";
import { replayCheck } from "../src/payouts/replay";
import { AT, OPS } from "./kit";
import { writtenBatch } from "./sign-kit";

/** The kit's RPC, whose `getTransaction` of `signature` fails `failures` times (a 429) before it answers. */
function flaky(rpc: SolanaRpc, signature: string, failures: number) {
  let left = failures;
  const r = rpc as unknown as Record<string, (...a: unknown[]) => { send: (...b: unknown[]) => Promise<unknown> }>;
  const read = r.getTransaction!;
  r.getTransaction = (...a: unknown[]) => {
    if (a[0] !== signature || left <= 0) return read(...a);
    left -= 1;
    return { send: async () => Promise.reject(Object.assign(new Error("HTTP 429"), { name: "TooManyRequests" })) };
  };
  return rpc;
}

describe("the replay guard's retries", () => {
  test("a read that fails twice, then answers: the plan goes on after two doubling waits", async () => {
    const { chain, text } = await writtenBatch();
    const dust = chain.transfer(AT("z"), OPS, 0n, null);
    const waits: number[] = [];
    const retry = { attempts: 4, firstWaitMs: 500, wait: async (ms: number) => void waits.push(ms) };
    const result = await replayCheck(flaky(chain.rpc(), dust, 2), checkPlan(JSON.parse(text)), { retry });
    expect([result.read > 0, waits]).toEqual([true, [500, 1_000]]);
  });

  test("a read that never answers: refused once the attempts run out, naming the signature", async () => {
    const { chain, text } = await writtenBatch();
    const dust = chain.transfer(AT("z"), OPS, 0n, null);
    const waits: number[] = [];
    const retry = { attempts: 4, firstWaitMs: 500, wait: async (ms: number) => void waits.push(ms) };
    const attempt = replayCheck(flaky(chain.rpc(), dust, 99), checkPlan(JSON.parse(text)), { retry });
    await expect(attempt).rejects.toThrow(`${dust} could not be read (the read failed (TooManyRequests), 4 attempts)`);
    expect(waits).toEqual([500, 1_000, 2_000]); // 3.5 s in all, then fail closed
  });
});
