/**
 * Purpose: the keeper's pool-price task (Sprint 43): a pool-price campaign's resolution is the track and then
 *          `resolve_campaign` with the window in the proof slot, the record taken from the captured pool itself; and the
 *          window runs from the lead before entries close until the deadline, only while the campaign is open.
 *          Filter: `bun test services/keeper -t "pool window task"`.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { address, generateKeyPairSigner, type Address } from "@solana/kit";
import { CPMM_PROGRAM_ID, ReaderKind, Status, poolWindowAddress, type Campaign, type SolanaRpc } from "@brot/sdk/read";

import { isPool, poolResolveIxs, windowRuns } from "../src/pool-window";
import type { LandingContext } from "../src/landing";

const POOL = address("FJk9sajdc2Q4heRPPu3yLzkmf2ZByZkpiHQLv9e2bn5A");
const RECORD = address("EMunVXua9PdM1zoaj5mJrZBF7Bi4boykVR8oCHm6vWeV");
const poolBytes = new Uint8Array(readFileSync("tests/fixtures/pool-cpmm-sol-active.bin"));

const rpc = {
  getAccountInfo: () => ({
    send: async () => ({
      value: { owner: CPMM_PROGRAM_ID, data: [Buffer.from(poolBytes).toString("base64"), "base64"] },
    }),
  }),
} as unknown as SolanaRpc;

const campaign = (over: Partial<Campaign>) =>
  ({
    kind: ReaderKind.PoolPriceAverage,
    status: Status.Open,
    metricAccount: POOL,
    entriesCloseAt: 10_000n,
    deadlineAt: 31_600n,
    ...over,
  }) as Campaign;

describe("pool window task", () => {
  test("the resolution tracks first, then reads the window in the proof slot", async () => {
    const ctx = { rpc, payer: await generateKeyPairSigner() } as unknown as LandingContext;
    const at = address("11111111111111111111111111111112") as Address;
    const [track, resolve] = await poolResolveIxs(ctx, { address: at, campaign: campaign({}) });
    expect(track.accounts?.[4]?.address).toBe(RECORD);
    expect(resolve.accounts?.[2]?.address).toBe(await poolWindowAddress(at));
  });

  test("the window runs from the lead before entries close to the deadline, while the campaign is open", () => {
    expect(isPool(campaign({}))).toBe(true);
    expect(isPool(campaign({ kind: ReaderKind.PriceTouch }))).toBe(false);
    const c = campaign({});
    expect([9_399n, 9_400n, 31_600n, 31_601n].map((now) => windowRuns(c, now, 600n))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(windowRuns(campaign({ status: Status.InReview }), 20_000n, 600n)).toBe(false);
  });
});
