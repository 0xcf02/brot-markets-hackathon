/**
 * Purpose: the heartbeat's dust swap (Sprint 43): Raydium's vault authority derived as the captured vault's own
 *          owner says, `swap_base_input`'s discriminator, arguments and 13 accounts in Raydium's order with their
 *          roles, and when the heartbeat is due (from the gap cap before the window to the first swap after it).
 *          Filter: `bun test services/keeper -t "pool heartbeat"`.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { AccountRole, address, getAddressDecoder } from "@solana/kit";

import { buildDustSwap, heartbeatDue, poolAuthority, SWAP_BASE_INPUT } from "../src/pool-swap";

const CPMM = address("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");
const vault0 = readFileSync("tests/fixtures/pool-cpmm-sol-active-vault0.bin");
const a = (n: number) => getAddressDecoder().decode(new Uint8Array(32).fill(n));

describe("pool heartbeat", () => {
  test("the vault authority is the one the captured vault names as its owner", async () => {
    const owner = getAddressDecoder().decode(new Uint8Array(vault0.subarray(32, 64)));
    expect(await poolAuthority(CPMM)).toBe(owner);
  });

  test("swap_base_input carries its discriminator, its two amounts and Raydium's 13 accounts", async () => {
    const pool = {
      program: CPMM,
      pool: a(1),
      ammConfig: a(2),
      vaults: [a(3), a(4)] as [ReturnType<typeof a>, ReturnType<typeof a>],
      mints: [a(5), a(6)] as [ReturnType<typeof a>, ReturnType<typeof a>],
      tokenPrograms: [a(7), a(8)] as [ReturnType<typeof a>, ReturnType<typeof a>],
      record: a(9),
    };
    const ix = await buildDustSwap(pool, {
      payer: a(10),
      accounts: [a(11), a(12)],
      from: 1,
      amountIn: 5n,
      minimumOut: 0n,
    });
    expect([...ix.data!.subarray(0, 8)]).toEqual([...SWAP_BASE_INPUT]);
    expect(new DataView(ix.data!.buffer).getBigUint64(8, true)).toBe(5n);
    expect(ix.data!.length).toBe(24);
    const accounts = ix.accounts!.map((x) => [x.address, x.role]);
    expect(accounts).toEqual([
      [a(10), AccountRole.READONLY_SIGNER],
      [await poolAuthority(CPMM), AccountRole.READONLY],
      [a(2), AccountRole.READONLY],
      [a(1), AccountRole.WRITABLE],
      [a(12), AccountRole.WRITABLE],
      [a(11), AccountRole.WRITABLE],
      [a(4), AccountRole.WRITABLE],
      [a(3), AccountRole.WRITABLE],
      [a(8), AccountRole.READONLY],
      [a(7), AccountRole.READONLY],
      [a(6), AccountRole.READONLY],
      [a(5), AccountRole.READONLY],
      [a(9), AccountRole.WRITABLE],
    ]);
  });

  test("the heartbeat runs from the lead before the window until a swap lands after the deadline", () => {
    const at = { entriesCloseAt: 10_000n, deadlineAt: 40_000n, lead: 300n, idle: 60n };
    expect(heartbeatDue({ ...at, now: 9_600n, lastUpdate: 1n })).toBe(false);
    expect(heartbeatDue({ ...at, now: 9_700n, lastUpdate: 1n })).toBe(true);
    expect(heartbeatDue({ ...at, now: 20_000n, lastUpdate: 19_959n })).toBe(false);
    expect(heartbeatDue({ ...at, now: 20_000n, lastUpdate: 19_940n })).toBe(true);
    expect(heartbeatDue({ ...at, now: 40_100n, lastUpdate: 39_990n })).toBe(true);
    expect(heartbeatDue({ ...at, now: 40_200n, lastUpdate: 40_050n })).toBe(false);
  });
});
