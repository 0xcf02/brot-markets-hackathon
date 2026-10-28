/**
 * Purpose: the listing never pages forever (Sprint 33's fix round, after an out-of-memory stop on 2026-10-28): a node
 *          whose next page repeats the cursor ends the listing with `ListingStuck`, after a bounded number of calls;
 *          and the test chain refuses a script that lists one signature twice. Bounded by construction: a call
 *          counter that fails the test past ten calls, and a hard timeout.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round)
 */
import { describe, expect, test } from "bun:test";
import type { SolanaRpc } from "@brot/sdk/read";

import { ListingStuck, listNewer } from "../src/listing";
import { ADDR, scripted, SIG, txOf } from "./fake-chain";

describe("a listing that does not advance", () => {
  test("a node repeating its page ends the listing at once", async () => {
    let calls = 0;
    const page = [{ signature: SIG("a"), slot: 1n, err: null }];
    const rpc = {
      getSignaturesForAddress: () => ({
        send: async () => {
          calls += 1;
          if (calls > 10) throw new Error("paged past the bound");
          return page;
        },
      }),
    } as unknown as SolanaRpc;
    await expect(listNewer(rpc, ADDR(2), null, { pageSize: 1, timeoutMs: 1_000 })).rejects.toThrow(ListingStuck);
    expect(calls).toBe(2);
  }, 5_000);

  test("the test chain refuses one signature listed twice", async () => {
    const { rpc } = scripted({ txs: [txOf("s", 1, []), txOf("s", 2, [])] });
    const list = rpc.getSignaturesForAddress as unknown as (at: string, c: object) => { send(): Promise<unknown> };
    const at = txOf("s", 1, []).transaction.message.accountKeys[1] as string;
    await expect(list(at, { limit: 1, before: SIG("s") }).send()).rejects.toThrow("twice");
  }, 5_000);
});
