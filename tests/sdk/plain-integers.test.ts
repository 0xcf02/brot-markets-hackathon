/**
 * Purpose: the SDK's plain-integer transport (packages/sdk/src/read/plain-integers.ts, bug #10): every bigint Kit can
 *          hand over becomes the same number, through arrays and plain objects, so JSON.stringify writes it as a number
 *          even with a page's `BigInt.prototype.toJSON`; a bigint beyond 2^53 − 1 and every other value stay as they
 *          were; the request's other fields reach the transport unchanged. Filter: `bun test tests/sdk -t "plain"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (bug #10, 2026-11-17)
 */
import { describe, expect, test } from "bun:test";
import type { RpcTransport } from "@solana/kit";
import { plainIntegers, withPlainIntegers } from "@brot/sdk/read";

describe("plain integers", () => {
  test("each bigint within 2^53 - 1 becomes its number, in arrays and plain objects", () => {
    const params = [
      "Prog1111111111111111111111111111111111111111",
      {
        encoding: "base64",
        filters: [{ dataSize: 96n }, { memcmp: { offset: 3n, bytes: "abc", encoding: "base58" } }],
      },
      160n,
      -(2n ** 53n - 1n),
    ];
    expect(plainIntegers(params)).toEqual([
      "Prog1111111111111111111111111111111111111111",
      { encoding: "base64", filters: [{ dataSize: 96 }, { memcmp: { offset: 3, bytes: "abc", encoding: "base58" } }] },
      160,
      -(2 ** 53 - 1),
    ]);
  });

  test("a bigint beyond 2^53 - 1 and every other value stay as they were", () => {
    const bytes = Uint8Array.of(1, 2, 3);
    const date = new Date(0);
    expect(plainIntegers(2n ** 53n)).toBe(2n ** 53n);
    expect(plainIntegers(-(2n ** 60n))).toBe(-(2n ** 60n));
    expect(plainIntegers(bytes)).toBe(bytes);
    expect(plainIntegers(date)).toBe(date);
    for (const v of ["x", 7, true, null, undefined]) expect(plainIntegers(v)).toBe(v);
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { size: 5n });
    expect(plainIntegers(bare)).toEqual({ size: 5 });
  });

  test("written with a page's BigInt toJSON, the payload still carries numbers", () => {
    const proto = BigInt.prototype as unknown as { toJSON?: (this: bigint) => string };
    proto.toJSON = function () {
      return this.toString();
    };
    try {
      const payload = { jsonrpc: "2.0", id: "1", method: "getMinimumBalanceForRentExemption", params: [160n] };
      expect(JSON.stringify(payload)).toContain('"params":["160"]');
      expect(JSON.stringify(plainIntegers(payload))).toContain('"params":[160]');
    } finally {
      delete proto.toJSON;
    }
  });

  test("the transport gets the request's other fields unchanged", async () => {
    const seen: Parameters<RpcTransport>[0][] = [];
    const inner = (async (request: Parameters<RpcTransport>[0]) => (seen.push(request), "ok")) as RpcTransport;
    const signal = new AbortController().signal;
    const payload = { jsonrpc: "2.0", id: "7", method: "getBlockHeight", params: [{ minContextSlot: 42n }] };
    expect(await withPlainIntegers(inner)<string>({ payload, signal })).toBe("ok");
    expect(seen).toEqual([{ payload: { ...payload, params: [{ minContextSlot: 42 }] }, signal }]);
    expect(seen[0].signal).toBe(signal);
    expect(payload.params[0].minContextSlot).toBe(42n);
  });
});
