/**
 * Purpose: the one `getProgramAccounts` brot-rpc carries (Sprint 36 lane s36f1, the pre-beta pass's F1;
 *          services/rpc/src/program-accounts.ts): a campaign's added prizes and a wallet's vouchers pass in exactly the
 *          shape the kit writes for the site, and every other shape is refused before the upstream sees it, one test
 *          each: another program, no config, no filters, another encoding, `dataSlice`, `withContext`, `minContextSlot`,
 *          a commitment but `confirmed`, a missing, extra, moved or short memcmp, another kind, the filters out of order,
 *          an extra key in a filter, a second parameter. The answer is cut by owner; since the fix round it is served
 *          again for `LIST_CACHE_MS` by its kind and key, and the lists' own buckets limit the misses. Filter:
 *          `bun test services/rpc`. Fix lane s36f2's client bucket (ten at once, one a second): list-gate.test.ts.
 * Version: 0.3.0 (fix lane s36f2: the client's bucket for browsing; 0.2.0, the fix round: the cache, the buckets)
 * Sprint:  36 (pre-beta verification), fix lanes s36f1 and s36f2
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address, type Base58EncodedBytes } from "@solana/kit";
import { accountFilters, PROGRAM_ID, SPL_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "@brot/sdk/read";

import { createListGate, LIST_GLOBAL, LIST_PER_CLIENT } from "../src/list-gate";
import { LIST_CACHE_MS, LIST_MAX_ITEMS } from "../src/program-accounts";
import { CODE, REFUSED } from "../src/relay";
import { account, ADDR, setup, siteRpc } from "./kit";

const KEY = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin" as Address;
/** `n` new addresses, each a list's key the relay has not cached. */
const freshKeys = async (n: number) =>
  Promise.all(Array.from({ length: n }, async () => String((await generateKeyPairSigner()).address)));

/** The params the kit writes for `rpc.getProgramAccounts(...)`, as the site's `listBy` calls it. */
async function wireParams(kind: "prizeSponsor" | "voucher", offset = 3n, bytes: string = KEY): Promise<unknown[]> {
  let sent: unknown[] = [];
  const { rpc, restore } = siteRpc(async (request) => {
    const body = JSON.parse(await request.text());
    sent = body.params;
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: [] }));
  });
  const memcmp = { offset, bytes: bytes as Base58EncodedBytes, encoding: "base58" as const };
  try {
    await rpc
      .getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters: [...accountFilters(kind), { memcmp }] })
      .send();
  } finally {
    restore();
  }
  return sent;
}

const owned = (owner: string) => [{ pubkey: ADDR, account: account(owner, 9) }];

describe("brot-rpc carries the site's two lists, and only those", () => {
  test("a campaign's prizes and a wallet's vouchers pass as the kit writes them", async () => {
    for (const kind of ["prizeSponsor", "voucher"] as const) {
      const r = setup({ answer: () => ({ result: owned(PROGRAM_ID) }) });
      const first = await r.call("getProgramAccounts", await wireParams(kind));
      expect(first.json.result).toEqual(owned(PROGRAM_ID));
      expect(r.calls.map((c) => c.method)).toEqual(["getProgramAccounts"]);
    }
  });

  test("the fix round: an answer is served again for LIST_CACHE_MS, by its kind and key only", async () => {
    const r = setup({ answer: () => ({ result: owned(PROGRAM_ID) }) });
    const vouchers = await wireParams("voucher");
    await r.call("getProgramAccounts", vouchers);
    // The same list, its keys written in another order: one canonical key, served from the cache.
    const [, c] = vouchers as [string, Record<string, any>];
    const reordered = [vouchers[0], { filters: c.filters, commitment: c.commitment, encoding: c.encoding }];
    expect((await r.call("getProgramAccounts", reordered)).json.result).toEqual(owned(PROGRAM_ID));
    expect(r.calls).toHaveLength(1);
    // Another key, or the other kind on the same key, reaches the upstream.
    await r.call("getProgramAccounts", await wireParams("voucher", 3n, SPL_TOKEN_PROGRAM_ID));
    await r.call("getProgramAccounts", await wireParams("prizeSponsor"));
    expect(r.calls).toHaveLength(3);
    r.clock.now += LIST_CACHE_MS;
    await r.call("getProgramAccounts", vouchers);
    expect(r.calls).toHaveLength(4);
    expect(LIST_CACHE_MS).toBeGreaterThanOrEqual(2_000);
    expect(LIST_CACHE_MS).toBeLessThanOrEqual(5_000);
  });

  test("the fix round: the lists' own buckets, per client and shared, limit what misses the cache", async () => {
    const r = setup({ answer: () => ({ result: [] }) });
    const keys = [KEY, ...(await freshKeys(LIST_PER_CLIENT.burst))];
    const ip = { "cf-connecting-ip": "203.0.113.7" };
    const codes: unknown[] = [];
    for (const key of keys)
      codes.push((await r.call("getProgramAccounts", await wireParams("voucher", 3n, key), ip)).json.error?.code);
    // Ten at once per client, then one a second; a cached list takes no token.
    expect(codes).toEqual([...Array<undefined>(LIST_PER_CLIENT.burst).fill(undefined), REFUSED.rate]);
    expect(r.calls).toHaveLength(LIST_PER_CLIENT.burst);
    expect((await r.call("getProgramAccounts", await wireParams("voucher"), ip)).json.result).toEqual([]);
    r.clock.now += 1_000;
    expect(
      (await r.call("getProgramAccounts", await wireParams("voucher", 3n, keys.at(-1)), ip)).json.error,
    ).toBeUndefined();
    // The shared bucket: every client together stops at its burst, then earns its rate back.
    const clock = { now: 1_800_000_000_000 };
    const gate = createListGate(() => clock.now);
    const taken = Array.from({ length: LIST_GLOBAL.burst + 1 }, (_, i) => gate.take(`client-${i}`));
    expect(taken.filter(Boolean)).toHaveLength(LIST_GLOBAL.burst);
    expect(taken.at(-1)).toBe(false);
    clock.now += 1_000;
    expect(gate.take("client-late")).toBe(true);
    expect(LIST_PER_CLIENT).toEqual({ ratePerSecond: 1, burst: 10 });
  });

  test("the fix round (red team L1): a list longer than LIST_MAX_ITEMS is refused, not relayed", async () => {
    const long = Array.from({ length: LIST_MAX_ITEMS + 1 }, () => owned(PROGRAM_ID)[0]);
    const r = setup({ answer: () => ({ result: long }) });
    const { json } = await r.call("getProgramAccounts", await wireParams("voucher"));
    expect(json.error?.code).toBe(CODE.upstream);
    const ok = setup({ answer: () => ({ result: long.slice(1) }) });
    expect((await ok.call("getProgramAccounts", await wireParams("voucher"))).json.result).toHaveLength(LIST_MAX_ITEMS);
  });

  test("an account of another owner in the answer comes back without its data", async () => {
    const r = setup({ answer: () => ({ result: owned(SYSTEM_PROGRAM_ID) }) });
    const { json } = await r.call("getProgramAccounts", await wireParams("voucher"));
    expect(json.result[0].account.owner).toBe(SYSTEM_PROGRAM_ID);
    expect(json.result[0].account.data).toEqual(["", "base64"]);
  });

  const refused = async (params: unknown[]) => {
    const r = setup();
    const { json } = await r.call("getProgramAccounts", params);
    expect(r.calls).toEqual([]);
    return json.error?.code;
  };
  const config = async (edit: (c: Record<string, any>) => void, kind: "prizeSponsor" | "voucher" = "voucher") => {
    const [program, c] = await wireParams(kind);
    edit(c as Record<string, any>);
    return [program, c];
  };

  test("another program's accounts", async () => {
    const [, c] = await wireParams("voucher");
    expect(await refused([SPL_TOKEN_PROGRAM_ID, c])).toBe(CODE.params);
  });
  test("no config, and a config without filters or with none", async () => {
    expect(await refused([PROGRAM_ID])).toBe(CODE.params);
    expect(await refused(await config((c) => delete c.filters))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.filters = [])))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.filters = null)))).toBe(CODE.params);
  });
  test("another encoding, or none", async () => {
    for (const encoding of ["base58", "jsonParsed", "base64+zstd", undefined])
      expect(await refused(await config((c) => (c.encoding = encoding)))).toBe(CODE.params);
  });
  test("dataSlice, withContext, minContextSlot, an unknown commitment and any other option", async () => {
    // The kit writes `commitment: "confirmed"` (its default); a commitment is typed like every other method's.
    const [, sent] = (await wireParams("voucher")) as [unknown, Record<string, unknown>];
    expect(sent.commitment).toBe("confirmed");
    expect(await refused(await config((c) => (c.dataSlice = { offset: 0, length: 8 })))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.withContext = true)))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.minContextSlot = 1)))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.commitment = "recent")))).toBe(CODE.params);
    // The fix round (diff audit I-2): only what the site sends, `confirmed`; another or none is refused.
    for (const commitment of ["finalized", "processed", undefined])
      expect(await refused(await config((c) => (c.commitment = commitment)))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.changedSinceSlot = 1)))).toBe(CODE.params);
  });
  test("the kind's filters without the memcmp, or with a second one", async () => {
    expect(await refused(await config((c) => c.filters.pop()))).toBe(CODE.params);
    expect(await refused(await config((c) => c.filters.push(c.filters[2])))).toBe(CODE.params);
  });
  test("the memcmp at another offset, of another length, or of another encoding", async () => {
    for (const offset of [0, 35, 4, "3"])
      expect(await refused(await config((c) => (c.filters[2].memcmp.offset = offset)))).toBe(CODE.params);
    for (const bytes of ["1", "11111111", `${KEY}1`, "0OIl".repeat(10), 3])
      expect(await refused(await config((c) => (c.filters[2].memcmp.bytes = bytes)))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.filters[2].memcmp.encoding = "base64")))).toBe(CODE.params);
    expect(await refused(await config((c) => delete c.filters[2].memcmp.encoding))).toBe(CODE.params);
  });
  test("another kind, or one kind's size with another's tag", async () => {
    for (const kind of ["campaign", "entry", "join", "openingCredits", "ticket"] as const) {
      const other = JSON.parse(JSON.stringify(accountFilters(kind), (_, v) => (typeof v === "bigint" ? Number(v) : v)));
      expect(await refused(await config((c) => c.filters.splice(0, 2, ...other)))).toBe(CODE.params);
    }
    const [, sponsor] = (await wireParams("prizeSponsor")) as [unknown, Record<string, any>];
    expect(await refused(await config((c) => (c.filters[1] = sponsor.filters[1])))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.filters[0] = { dataSize: 1_024 })))).toBe(CODE.params);
  });
  test("the filters out of order", async () => {
    expect(await refused(await config((c) => c.filters.reverse()))).toBe(CODE.params);
    expect(await refused(await config((c) => c.filters.splice(0, 2, c.filters[1], c.filters[0])))).toBe(CODE.params);
  });
  test("an extra key in a filter or inside its memcmp", async () => {
    expect(await refused(await config((c) => (c.filters[0].memcmp = c.filters[1].memcmp)))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.filters[2].dataSize = 96)))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.filters[2].memcmp.length = 32)))).toBe(CODE.params);
    expect(await refused(await config((c) => (c.filters[1].memcmp.extra = 1)))).toBe(CODE.params);
  });
  test("a second parameter after the config", async () => {
    expect(await refused([...(await wireParams("voucher")), {}])).toBe(CODE.params);
  });
});
