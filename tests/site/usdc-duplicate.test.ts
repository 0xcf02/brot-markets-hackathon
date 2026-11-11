/**
 * Purpose: the creation box's duplicate-question check in the draft's currency (D-011, fixed 2026-11-11). The program
 *          keys a question on the opening's own currency (`math/question.rs`: kind, direction, account, target, the
 *          deadline on its grid, epoch, currency), so the same question in SOL and in USDC are two questions; the box
 *          computed the key with SOL fixed, so a USDC draft would have been pointed at a SOL campaign it does not
 *          collide with, and missed the USDC one it does. The marker's address is the SDK's builder's.
 *          Filter: `bun test tests/ -t "duplicate question in the draft's currency"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */
import { describe, expect, test } from "bun:test";
import { address, createNoopSigner } from "@solana/kit";

import { Currency, Direction, questionAddress, questionKey, ReaderKind, Tier } from "@brot/sdk/read";
import { buildHouseOpenCampaign, type OpeningChoice } from "@brot/sdk/tx";

import { markerOf } from "../../app/features/open-campaign/duplicate";

const MINT = address("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const GRID = 300;
const choice: OpeningChoice = {
  kind: ReaderKind.SupplyAtMost,
  direction: Direction.Above,
  feedId: new Uint8Array(32),
  target: 990_000n,
  deadlineAt: 1_800_000_000n,
  epoch: 0n,
  metricAccount: MINT,
  tier: Tier.Loaf,
};
const keyOf = (currency: Currency) =>
  questionAddress(
    questionKey({ ...choice, metricAccount: MINT, direction: Direction.Above, epoch: 0n, currency }, GRID),
  );

describe("duplicate question in the draft's currency", () => {
  test("a USDC draft looks for the USDC question's marker, a SOL draft for the SOL one", async () => {
    const usdc = await markerOf({ ...choice, currency: Currency.Usdc }, GRID);
    const sol = await markerOf(choice, GRID);
    expect(usdc).toBe(await keyOf(Currency.Usdc));
    expect(sol).toBe(await keyOf(Currency.Sol));
    expect(usdc).not.toBe(sol);
  });

  test("the marker is the one the SDK's opening names", async () => {
    const args = { id: 1n, kind: choice.kind, direction: Direction.Above, target: choice.target };
    const ix = await buildHouseOpenCampaign({
      opener: createNoopSigner(address("CeehYWp5KFXpZyFx8kUarjv4PPPPSPaxiZAPN3qR5tFU")),
      args: { ...args, deadlineAt: choice.deadlineAt, epoch: 0n, expectedParamsVersion: 0, currency: Currency.Usdc },
      metricAccount: MINT,
      questionGridSecs: GRID,
      usdc: { mint: MINT },
    });
    const accounts = (ix.accounts ?? []).map((a) => a.address as string);
    expect(accounts).toContain(await markerOf({ ...choice, currency: Currency.Usdc }, GRID));
    expect(accounts).not.toContain(await markerOf(choice, GRID));
  });
});
