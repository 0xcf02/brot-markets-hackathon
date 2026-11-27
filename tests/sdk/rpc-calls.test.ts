/**
 * Purpose: the SDK's call count (packages/sdk/src/read/rpc-calls.ts, RPC round 3): every request's method is counted
 *          once as it leaves, a batch's each, answered or failed; a take hands the counts over and starts again; the
 *          request reaches the transport unchanged; `rpcFor` with a count counts what Kit sends.
 *          Filter: `bun test tests/sdk -t "rpc calls"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (RPC round 3, 2026-11-23)
 */
import { describe, expect, test } from "bun:test";
import { address, type RpcTransport } from "@solana/kit";
import { createRpcCalls, methodsOf, rpcFor, withCallCount } from "@brot/sdk/read";

describe("rpc calls", () => {
  test("counts by method, hands them over once, and starts again", () => {
    const calls = createRpcCalls();
    expect(calls.take()).toBeNull();
    for (const m of ["getMultipleAccounts", "getMultipleAccounts", "getSlot"]) calls.count(m);
    expect(calls.take()).toEqual({ getMultipleAccounts: 2, getSlot: 1 });
    expect(calls.take()).toBeNull();
    calls.count("simulateTransaction");
    expect(calls.take()).toEqual({ simulateTransaction: 1 });
  });

  test("reads the method of one request, of each in a batch, and names anything else unknown", () => {
    expect(methodsOf({ jsonrpc: "2.0", id: 1, method: "getSlot" })).toEqual(["getSlot"]);
    expect(methodsOf([{ method: "getSlot" }, { method: "getBalance" }, {}])).toEqual([
      "getSlot",
      "getBalance",
      "unknown",
    ]);
    for (const p of [null, "getSlot", 7, { method: 3 }]) expect(methodsOf(p)).toEqual(["unknown"]);
  });

  test("a counted transport hands the request over unchanged, and a failed call is counted too", async () => {
    const calls = createRpcCalls();
    const seen: Parameters<RpcTransport>[0][] = [];
    let fail = false;
    const inner = (async (request: Parameters<RpcTransport>[0]) => {
      seen.push(request);
      if (fail) throw new Error("429");
      return "ok";
    }) as RpcTransport;
    const signal = new AbortController().signal;
    const payload = { jsonrpc: "2.0", id: "1", method: "getAccountInfo", params: ["x"] };
    const counted = withCallCount(inner, calls);
    expect(await counted<string>({ payload, signal })).toBe("ok");
    expect(seen[0]).toEqual({ payload, signal });
    expect(seen[0].payload).toBe(payload);
    fail = true;
    await expect(counted<string>({ payload, signal })).rejects.toThrow("429");
    expect(calls.take()).toEqual({ getAccountInfo: 2 });
  });

  test("rpcFor with a count counts every method Kit sends, and without one nothing changes", async () => {
    const real = globalThis.fetch;
    const bodies: string[] = [];
    globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
      bodies.push(String(init?.body));
      const id = (JSON.parse(String(init?.body)) as { id: unknown }).id;
      return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: { context: { slot: 1 }, value: [null] } }), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    try {
      const calls = createRpcCalls();
      const rpc = rpcFor("http://127.0.0.1:9", calls);
      const at = address("11111111111111111111111111111111");
      await rpc.getMultipleAccounts([at], { encoding: "base64" }).send();
      await rpc.getMultipleAccounts([at], { encoding: "base64" }).send();
      expect(calls.take()).toEqual({ getMultipleAccounts: 2 });
      await rpcFor("http://127.0.0.1:9").getMultipleAccounts([at], { encoding: "base64" }).send();
      expect(calls.take()).toBeNull();
      expect(bodies).toHaveLength(3);
    } finally {
      globalThis.fetch = real;
    }
  });
});
