/**
 * Purpose: the SDK's mirror of the pool-price kind on the program's own captured Raydium accounts (Sprint 43): the
 *          pool, the record and the mints read as the program reads them, the opening's nine checks refusing in the
 *          program's order with its errors (the same cases as programs/brot-markets/tests/readers_pool_opening.rs),
 *          and the window's scan and median (as readers_pool_window.rs). Filter: `bun test tests/ -t "pool price sdk"`.
 * Version: 0.1.1 (Sprint 44: the mainnet build opens the kind since T-3b; only a devnet-owned pool is refused there)
 * Sprint:  43 (the pool-price kind); 44
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
  CPMM_DEVNET_PROGRAM_ID,
  CPMM_PROGRAM_ID,
  Direction,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  WSOL_MINT,
  checkPoolMint,
  freshWindow,
  isRefusal,
  netOf,
  poolEdges,
  poolMedian,
  poolOpeningAccounts,
  poolQuoteSide,
  poolSpot,
  poolVaultAmount,
  readCpmmPool,
  readPoolRecord,
  scanPool,
  validatePoolOpening,
  type PoolOpening,
} from "@brot/sdk/read";

const fx = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}.bin`));
const ACTIVE = "FJk9sajdc2Q4heRPPu3yLzkmf2ZByZkpiHQLv9e2bn5A";
const at = (address: string, owner: string, name: string) => ({ address, owner, data: fx(name) });
const accounts = () => [
  at("EMunVXua9PdM1zoaj5mJrZBF7Bi4boykVR8oCHm6vWeV", CPMM_PROGRAM_ID, "pool-cpmm-sol-active-record"),
  at("Bv1a7cEj5aRnJQhMw4kRQqAFesMSd5LwcDnUzq52BMmr", SPL_TOKEN_PROGRAM_ID, "pool-cpmm-sol-active-base"),
  at("2iiPufaSq7r5HAM1xpU7RgDXKLi7mjr3EHa2RT6XZ1YV", SPL_TOKEN_PROGRAM_ID, "pool-cpmm-sol-active-vault0"),
  at("H5yeZaYgJax2iATAu8WXJMumR5hTTcaqncwZxSdVNqXF", SPL_TOKEN_PROGRAM_ID, "pool-cpmm-sol-active-vault1"),
];
const pool = readCpmmPool(CPMM_PROGRAM_ID, fx("pool-cpmm-sol-active"));
const record = readPoolRecord(CPMM_PROGRAM_ID, fx("pool-cpmm-sol-active-record"), ACTIVE, false);
const spot = poolSpot(
  netOf(pool, 0, poolVaultAmount(SPL_TOKEN_PROGRAM_ID, fx("pool-cpmm-sol-active-vault0"))),
  netOf(pool, 1, poolVaultAmount(SPL_TOKEN_PROGRAM_ID, fx("pool-cpmm-sol-active-vault1"))),
);

function opening(edit: Partial<PoolOpening> = {}): PoolOpening {
  const now = record.lastUpdate + 5n;
  return {
    pool: at(ACTIVE, CPMM_PROGRAM_ID, "pool-cpmm-sol-active"),
    accounts: accounts(),
    kindParams: [50_000n, 1_000n, 21_600n, 259_200n, 120n, 0n, 0n, 0n],
    solUsd: () => ({ price: 9_000_000_000n, exponent: -8 }),
    usdcMint: null,
    direction: Direction.Above,
    target: spot * 2n,
    now,
    entriesCloseAt: now + 18n * 3_600n,
    deadlineAt: now + 24n * 3_600n,
    mainnetBuild: false,
    ...edit,
  };
}

function refusal(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (error) {
    if (isRefusal(error)) return error.errorName;
    throw error;
  }
}

describe("pool price sdk", () => {
  test("the pool, its record and its token read as the program reads them", () => {
    expect([pool.mints[0], pool.record as string]).toEqual([WSOL_MINT, accounts()[0].address]);
    expect(record.entries.length).toBe(100);
    expect(poolQuoteSide(pool, null)).toEqual({ quote: 0, sol: true });
    expect(refusal(() => checkPoolMint(TOKEN_2022_PROGRAM_ID, fx("pool-mint-t22-meta")))).toBeNull();
    expect(refusal(() => checkPoolMint(TOKEN_2022_PROGRAM_ID, fx("pool-mint-t22-fee")))).toBe("PoolMintNotAllowed");
    expect(refusal(() => checkPoolMint(SPL_TOKEN_PROGRAM_ID, fx("pool-mint-freeze")))).toBe("PoolMintAuthorityLive");
    const clmm = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";
    expect(refusal(() => readCpmmPool(clmm, fx("pool-clmm-sol-usdc")))).toBe("ReaderWrongOwner");
  });

  test("the opening's four accounts come from the pool itself, and only a pool the kind reads gives them", () => {
    const named = poolOpeningAccounts(CPMM_PROGRAM_ID, fx("pool-cpmm-sol-active"), null);
    expect(named as string[] | null).toEqual(accounts().map((a) => a.address));
    expect(poolOpeningAccounts(CPMM_PROGRAM_ID, fx("pool-cpmm-usdc"), null)).toBeNull();
    expect(
      poolOpeningAccounts("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", fx("pool-clmm-sol-usdc"), null),
    ).toBeNull();
  });

  test("a far target opens with the gap cap; each check refuses with the program's error", () => {
    expect(validatePoolOpening(opening())).toBe(120n);
    expect(validatePoolOpening(opening({ direction: Direction.Below, target: spot / 2n }))).toBe(120n);
    expect(validatePoolOpening(opening({ mainnetBuild: true }))).toBe(120n);
    const cases: [Partial<PoolOpening>, string][] = [
      [{ kindParams: [0n, 1_000n, 21_600n, 259_200n, 120n] }, "ReaderKindNotOpen"],
      // Sprint 44 (T-3b): the mainnet build opens kind 7; it refuses only a pool Raydium's devnet program owns.
      [{ mainnetBuild: true, pool: at(ACTIVE, CPMM_DEVNET_PROGRAM_ID, "pool-cpmm-sol-active") }, "ReaderWrongOwner"],
      [{ target: spot / 2n }, "TargetAlreadyTouched"],
      [{ target: (spot * 105n) / 100n }, "TargetTooClose"],
      [{ direction: Direction.Below, target: 0n }, "TargetUnreachable"],
      [{ kindParams: [10_000_000_000n, 1_000n, 21_600n, 259_200n, 120n] }, "PoolTooShallow"],
      [{ kindParams: [50_000n, 1_000n, 21_600n, 17_179_869_180n, 120n] }, "PoolTooYoung"],
      [{ accounts: [accounts()[0], accounts()[1], accounts()[3], accounts()[2]] }, "PoolRecordMismatch"],
    ];
    for (const [edit, expected] of cases)
      expect([expected, refusal(() => validatePoolOpening(opening(edit)))]).toEqual([expected, expected]);
    const early = record.entries[0].stamp + 100n;
    const tooEarly = opening({ now: early, entriesCloseAt: early + 64_800n, deadlineAt: early + 86_400n });
    expect(refusal(() => validatePoolOpening(tooEarly))).toBe("PoolRecordTooShort");
    const short = opening();
    expect(refusal(() => validatePoolOpening({ ...short, deadlineAt: short.entriesCloseAt + 21_599n }))).toBe(
      "WindowTooShort",
    );
  });

  test("the window: a steady pool's median, a gap marking its sub-windows, five spiked sub-windows ignored", () => {
    const start = 1_800_000_000n;
    const end = start + 11n * 3_600n;
    const b = poolEdges(start, end)!;
    const ring = (price: (t: bigint) => bigint) => {
      const out = [];
      let cumulative = 0n;
      for (let t = start - 60n; t <= end + 60n; t += 30n) {
        out.push({ stamp: t, cumulative });
        cumulative += price(t) * 30n;
      }
      return out;
    };
    const steady = freshWindow(start);
    scanPool(
      steady,
      ring(() => 5n << 32n),
      end + 60n,
      end + 61n,
      b,
      120n,
    );
    expect([steady.edgesMask, steady.quietMask, poolMedian(steady)]).toEqual([0x0fff, 0, 5n << 32n]);
    const spike = freshWindow(start);
    scanPool(
      spike,
      ring((t) => (t >= start && t < start + 5n * 3_600n ? 50n << 32n : 1n << 32n)),
      end + 60n,
      end + 61n,
      b,
      120n,
    );
    expect(poolMedian(spike)).toBe(1n << 32n);
    const gap = freshWindow(start);
    const edge = start + 3n * 3_600n;
    const holed = ring(() => 1n << 32n).filter((e) => e.stamp <= edge - 90n || e.stamp >= edge + 90n);
    scanPool(gap, holed, end + 60n, end + 61n, b, 120n);
    expect(gap.quietMask).toBe(0b1100);
  });
});
