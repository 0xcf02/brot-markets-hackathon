/**
 * Purpose: the token list (Sprint 43 §7.4) on a real mainnet CPMM pool's bytes (tests/fixtures, captured by
 *          scripts/capture-fixtures-pool.ts) and Pyth's real SOL/USD account: the pool openable with the sprint's five
 *          parameters, its ticker, liquidity and activity read from its own record; each refusal in the program's
 *          order (the kind closed, a floor above it, a pool too young, no record) kept apart with its error's name; the
 *          deepest openable token first; the pre-filter on the quote side; and `GET /api/v1/tokens` (503 until built,
 *          the list whole with its ETag and 304, no query). Filter: `bun test services/icons -t "token list"`.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
  CPMM_PROGRAM_ID,
  PYTH_RECEIVER_ID,
  readPoolRecord,
  poolVaultAmount,
  SOL_USD_ACCOUNT,
  SPL_TOKEN_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  type GlobalConfig,
} from "@brot/sdk/read";

import { buildList, DEFAULT_FLOOR_USD, usdcOf, worthReading, type TokenList } from "../src/tokens/build";
import type { Context, Read } from "../src/tokens/scan";
import { createHandler } from "../src/server";
import type { Icons } from "../src/icons";
import type { TokenLists } from "../src/tokens/list";

const fx = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}.bin`));
const POOL = "FJk9sajdc2Q4heRPPu3yLzkmf2ZByZkpiHQLv9e2bn5A";
const RECORD = "EMunVXua9PdM1zoaj5mJrZBF7Bi4boykVR8oCHm6vWeV";
const BASE = "Bv1a7cEj5aRnJQhMw4kRQqAFesMSd5LwcDnUzq52BMmr";
const VAULT0 = "2iiPufaSq7r5HAM1xpU7RgDXKLi7mjr3EHa2RT6XZ1YV";
const SPRINT = [50_000n, 1_000n, 21_600n, 259_200n, 120n, 0n, 0n, 0n];
const record = readPoolRecord(CPMM_PROGRAM_ID, fx("pool-cpmm-sol-active-record"), POOL, false);
const NOW = record.lastUpdate + 5n;

function read(edit: Partial<Read> = {}): Read {
  return {
    pool: POOL,
    quoteVault: VAULT0,
    sol: true,
    base: BASE,
    quoteGross: poolVaultAmount(SPL_TOKEN_PROGRAM_ID, fx("pool-cpmm-sol-active-vault0")),
    account: { address: POOL, owner: CPMM_PROGRAM_ID, data: fx("pool-cpmm-sol-active") },
    record: { address: RECORD, owner: CPMM_PROGRAM_ID, data: fx("pool-cpmm-sol-active-record") },
    mint: { address: BASE, owner: SPL_TOKEN_PROGRAM_ID, data: fx("pool-cpmm-sol-active-base") },
    metadata: null,
    ...edit,
  };
}

function ctx(slots = SPRINT, now = NOW): Context {
  const config = { kindParams: { slots }, usdcMint: SYSTEM_PROGRAM_ID } as unknown as GlobalConfig;
  const solUsd = { address: SOL_USD_ACCOUNT, owner: PYTH_RECEIVER_ID, data: fx("pyth-sol-usd-mainnet") };
  return { config, solUsd, clock: { slot: 1n, epoch: 1n, unixTimestamp: now } };
}

describe("token list", () => {
  test("a real active pool opens with the sprint's parameters, read from its own record", () => {
    const list = buildList([read()], ctx(), true, 1_000);
    expect(list.floorUsd).toBe(50_000);
    expect(list.kindOpen).toBe(true);
    expect(list.solUsd).toBeGreaterThan(0);
    const [token] = list.tokens;
    expect(token!.mint).toBe(BASE);
    expect(token!.openable).toBe(true);
    const [pool] = token!.pools;
    expect(pool!.refusal).toBeNull();
    expect(pool!.quote).toBe("SOL");
    expect(pool!.usd).toBeGreaterThanOrEqual(50_000);
    expect(pool!.lastSwap).toBe(Number(record.lastUpdate));
    expect(pool!.swaps24).toBe(record.entries.filter((e) => e.stamp >= NOW - 86_400n).length);
    expect(pool!.swaps24).toBeGreaterThan(0);
  });

  test("each refusal in the program's order, kept apart with its error's name", () => {
    const refusal = (r: Read, c: Context) => buildList([r], c, true, 1).tokens[0]!.pools[0]!.refusal;
    expect(refusal(read(), ctx([0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n]))).toBe("ReaderKindNotOpen");
    expect(buildList([read()], ctx([0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n]), true, 1).floorUsd).toBe(DEFAULT_FLOOR_USD);
    expect(refusal(read({ record: null }), ctx())).toBe("PoolRecordMismatch");
    const deep = [10n ** 12n, ...SPRINT.slice(1)];
    expect(refusal(read(), ctx(deep))).toBe("PoolTooShallow");
    const old = [...SPRINT.slice(0, 3), 10n ** 12n, ...SPRINT.slice(4)];
    expect(refusal(read(), ctx(old))).toBe("PoolTooYoung");
    expect(refusal(read(), ctx(SPRINT, 1n))).toBe("PoolNotTrading");
    const shallow = buildList([read()], ctx(deep), true, 1).tokens[0]!;
    expect(shallow.openable).toBe(false);
  });

  test("openable tokens first, then the others; a pool the reader cannot parse is not listed", () => {
    const other = read({ base: "So11111111111111111111111111111111111111112", record: null });
    const list = buildList([other, read(), read({ account: null, base: "x" })], ctx(), true, 1);
    expect(list.tokens.map((t) => [t.mint, t.openable])).toEqual([
      [BASE, true],
      ["So11111111111111111111111111111111111111112", false],
    ]);
  });

  test("the pre-filter keeps a pool whose quote side reaches the bar; an unset USDC mint is none", () => {
    const c = ctx();
    const price = { price: 9_000_000_000n, exponent: -8 };
    const found = [read(), read({ pool: "shallow", quoteGross: 1_000_000_000n })];
    expect(worthReading(found, price, 5_000).map((f) => f.pool)).toEqual([POOL]);
    expect(worthReading(found, null, 1).length).toBe(0);
    expect(usdcOf(c)).toBeNull();
  });

  test("the route: 503 until built, the list whole with its ETag and 304, no query", async () => {
    let served: ReturnType<TokenLists["current"]> = null;
    const lists: TokenLists = { current: () => served, refresh: async () => ({}) as TokenList };
    const handle = createHandler({} as Icons, lists);
    const get = (init: RequestInit = {}, path = "/api/v1/tokens") =>
      handle(new Request(`http://127.0.0.1${path}`, init));
    expect((await get()).status).toBe(503);
    const built = buildList([read()], ctx(), true, 1);
    served = { body: JSON.stringify(built), etag: '"e1"', built };
    const ok = await get();
    expect(ok.status).toBe(200);
    expect(ok.headers.get("etag")).toBe('"e1"');
    expect(ok.headers.get("cache-control")).toBe("public, max-age=300");
    expect(((await ok.json()) as TokenList).tokens[0]!.mint).toBe(BASE);
    expect((await get({ headers: { "if-none-match": '"e1"' } })).status).toBe(304);
    expect((await get({}, "/api/v1/tokens?q=BONK")).status).toBe(400);
    expect((await createHandler({} as Icons)(new Request("http://127.0.0.1/api/v1/tokens"))).status).toBe(503);
  });
});
