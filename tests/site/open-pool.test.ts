/**
 * Purpose: the creation box's pool-average kind (`PoolPriceAverage`, Sprint 43 section 6): a price per token typed in
 *          the pool's quote becomes the Q32.32 target the program stores, rounded away from the price and printed back
 *          as typed; the sentence names the token and its target per token; then, on the captured wSOL/FLOAT Raydium
 *          pool in LiteSVM, a draft built through the box, read through the site's RPC, accepted by the SDK's mirror
 *          and opened by the program with the very arguments the box built (the pool's four accounts after the slots),
 *          and each refusal the box shows sent straight to the program, which refuses it with the same error.
 *          Filter: `bun test tests/ -t "the creation box's pool-average kind"`.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site). Needs the SBF build.
 */
import { afterEach, describe, expect, test } from "bun:test";

import { poolQuoteSide, readCpmmPool } from "@brot/sdk/read";

import { poolPriceText, type PoolUnit } from "../../app/features/campaigns/pool-unit";
import { sentenceOf } from "../../app/features/campaigns/sentence";
import { EMPTY_DRAFT, type Draft } from "../../app/features/open-campaign/draft";
import { POOL_TARGET_MIN, poolTargetOf } from "../../app/features/open-campaign/pool-target";
import { readDraftAccounts } from "../../app/features/open-campaign/reads";
import * as I from "../brot/instructions";
import { POOL, poolWorld, spotOfCaptured } from "../brot/pool-kit";
import { fixtureBytes, FIXTURES } from "../brot/readers";
import { expectError, expectOk, send } from "../brot/setup";
import { DEFAULT_SWITCHES } from "../brot/config-defaults";
import { boxThenProgram, closeChains, expectBoxRefusal } from "./open-cases";

afterEach(closeChains);

const SOL_6: PoolUnit = { quote: "SOL", quoteDecimals: 9, baseDecimals: 6 };

/** The captured pool's unit, read the way the box reads it. */
function capturedUnit(): PoolUnit {
  const pool = readCpmmPool(FIXTURES["pool-cpmm-sol-active"].owner, fixtureBytes("pool-cpmm-sol-active"));
  const { quote } = poolQuoteSide(pool, null);
  return { quote: "SOL", quoteDecimals: pool.decimals[quote], baseDecimals: pool.decimals[quote === 0 ? 1 : 0] };
}

const draftAt = (target: string, direction: Draft["direction"] = "above"): Draft => ({
  ...EMPTY_DRAFT,
  kind: "average",
  account: POOL,
  direction,
  target,
  deadline: { days: 7 },
});

describe("the creation box's pool-average kind", () => {
  test("a price per token becomes the program's Q32.32 target, rounded away from the price", () => {
    // 0.0005 SOL per token of 6 decimals: 0.5 lamports per atom, 2^31 in Q32.32, exact either way.
    expect(poolTargetOf("0.0005", SOL_6, "above")).toBe(1n << 31n);
    expect(poolTargetOf("0.0005", SOL_6, "below")).toBe(1n << 31n);
    // 0.0003 is not exact in Q32.32: "at or above" rounds up, "at or below" down, one apart.
    const up = poolTargetOf("0.0003", SOL_6, "above") as bigint;
    expect(up - (poolTargetOf("0.0003", SOL_6, "below") as bigint)).toBe(1n);
    // At most 4 significant digits below 1, 2 decimals from 1 up; commas only group thousands.
    expect(poolTargetOf("0.00012345", SOL_6, "above")).toBeNull();
    expect(poolTargetOf("1.234", SOL_6, "above")).toBeNull();
    expect(poolTargetOf("1,250.5", SOL_6, "above")).not.toBeNull();
    expect(poolTargetOf("1,5", SOL_6, "above")).toBeNull();
    expect(poolTargetOf("0", SOL_6, "above")).toBeNull();
    // Too small for Q32.32 to keep its fourth digit: refused rather than stored rounded.
    const nine: PoolUnit = { quote: "SOL", quoteDecimals: 9, baseDecimals: 9 };
    expect(poolTargetOf("0.0000001", nine, "above")).toBeNull();
    expect(poolTargetOf("0.00003", nine, "above") as bigint).toBeGreaterThanOrEqual(POOL_TARGET_MIN);
  });

  test("the stored target prints back as the very number typed", () => {
    const usdc: PoolUnit = { quote: "USDC", quoteDecimals: 6, baseDecimals: 9 };
    for (const [text, unit] of [
      ["0.0005", SOL_6],
      ["0.0003", SOL_6],
      ["0.000000452", SOL_6],
      ["1.25", SOL_6],
      ["0.9999", SOL_6],
      ["12.5", usdc],
      ["0.1234", usdc],
    ] as const) {
      for (const direction of ["above", "below"] as const) {
        const stored = poolTargetOf(text, unit, direction);
        expect(stored === null ? null : poolPriceText(stored, unit)).toBe(text);
      }
    }
  });

  test("the sentence names the token and its target per token, and only names a campaign without the pool's unit", () => {
    const input = {
      kind: "PoolPriceAverage",
      direction: "Above",
      feedIdHex: null,
      target: (1n << 31n).toString(),
      priceExponent: 0,
      metricAccount: POOL,
    };
    expect(sentenceOf({ ...input, poolUnit: SOL_6, accountName: "$FLOAT (…BMmr)" })).toBe(
      "$FLOAT (…BMmr) averages at or above 0.0005 SOL per token in its Raydium pool",
    );
    expect(sentenceOf({ ...input, direction: "Below", poolUnit: SOL_6, accountName: null })).toBe(
      `Token (${POOL.slice(0, 4)}…${POOL.slice(-4)}) averages at or below 0.0005 SOL per token in its Raydium pool`,
    );
    expect(sentenceOf(input)).toBe(`Pool average campaign ${POOL.slice(0, 4)}…${POOL.slice(-4)}`);
  });

  test("a draft built through the box opens on the captured pool, with the pool's four accounts", async () => {
    const w = await poolWorld();
    const unit = capturedUnit();
    const target = poolPriceText(spotOfCaptured() * 2n, unit);
    const { check, program, rpc } = await boxThenProgram(w, w.creator, draftAt(target));
    const accounts = await readDraftAccounts(rpc, 1n, POOL, "average");
    expect(accounts.pool?.accounts.map((a) => a.address)).toEqual([
      FIXTURES["pool-cpmm-sol-active-record"].address,
      FIXTURES["pool-cpmm-sol-active-base"].address,
      FIXTURES["pool-cpmm-sol-active-vault0"].address,
      FIXTURES["pool-cpmm-sol-active-vault1"].address,
    ]);
    expect(check.verdict?.ok).toBe(true);
    expect(check.args?.target).toBe(poolTargetOf(target, unit, "above") as bigint);
    expectOk(await program());
  });

  test("each refusal the box shows by the pool's target is the program's", async () => {
    const unit = capturedUnit();
    const spot = spotOfCaptured();
    for (const [target, direction, error] of [
      [poolPriceText((spot * 105n) / 100n, unit), "above", "TargetTooClose"],
      [poolPriceText(spot / 2n, unit), "above", "TargetAlreadyTouched"],
      [poolPriceText((spot * 95n) / 100n, unit), "below", "TargetTooClose"],
    ] as const) {
      const w = await poolWorld();
      const { check, program } = await boxThenProgram(w, w.creator, draftAt(target, direction));
      expectBoxRefusal(check, error);
      expectError(await program(), error);
    }
  });

  test("switched off, the kind is refused by the box and by the program alike", async () => {
    const w = await poolWorld();
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, DEFAULT_SWITCHES)]));
    const target = poolPriceText(spotOfCaptured() * 2n, capturedUnit());
    const { check, program } = await boxThenProgram(w, w.creator, draftAt(target));
    expectBoxRefusal(check, "ReaderKindNotOpen");
    expectError(await program(), "ReaderKindNotOpen");
  });
});
