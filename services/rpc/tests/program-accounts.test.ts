/**
 * Purpose: the one `getProgramAccounts` brot-rpc carries (Sprint 36 lane s36f1, the pre-beta pass's F1;
 *          services/rpc/src/program-accounts.ts): a campaign's added prizes and a wallet's vouchers pass in exactly the
 *          shape the kit writes for the site, and every other shape is refused before the upstream sees it, one test
 *          each: another program, no config, no filters, another encoding, `dataSlice`, `withContext`, `minContextSlot`,
 *          an unknown commitment, a missing, extra, moved or short memcmp, another kind, the filters out of order, an
 *          extra key in a filter, a second parameter. The answer is cut by owner and never cached. Filter:
 *          `bun test services/rpc`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { describe, expect, test } from "bun:test";
import type { Address, Base58EncodedBytes } from "@solana/kit";
import { accountFilters, PROGRAM_ID, SPL_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "@brot/sdk/read";

import { CODE } from "../src/relay";
import { account, ADDR, setup, siteRpc } from "./kit";

const KEY = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin" as Address;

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
  test("a campaign's prizes and a wallet's vouchers pass as the kit writes them; the answer is not cached", async () => {
    for (const kind of ["prizeSponsor", "voucher"] as const) {
      const r = setup({ answer: () => ({ result: owned(PROGRAM_ID) }) });
      const params = await wireParams(kind);
      const first = await r.call("getProgramAccounts", params);
      expect(first.json.result).toEqual(owned(PROGRAM_ID));
      await r.call("getProgramAccounts", params);
      expect(r.calls.map((c) => c.method)).toEqual(["getProgramAccounts", "getProgramAccounts"]);
    }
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
