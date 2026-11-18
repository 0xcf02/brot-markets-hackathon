/**
 * Purpose: what an idle keeper cycle costs on the RPC, counted on the program's binary (RPC audit 2026-11-18, the
 *          Helius Free plan): with settlement on, the v5 steps, the voucher book and the hourly Pyth watch as main.ts
 *          wires them, an idle cycle is one `getMultipleAccounts`, its balances taken from that batch (no
 *          `getBalance`, no Clock read, no rent, no listing); a paid opening moves `open_campaigns`, so the next cycle
 *          lists and reads the new campaign at once; with a USDC mint the sweep's accounts join the head batch too.
 * Version: 0.1.0
 * Sprint:  RPC audit, 2026-11-18. Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";

import { openedCampaign } from "../../../tests/brot/flows";
import { runCycle, type CycleContext } from "../src/cycle";
import { createPythWatch, hourly } from "../src/pyth-watch";
import { SDK_V5_BUILDERS } from "../src/v5-builders";
import { newVoucherBook } from "../src/voucher-book";
import type { ChainRpc } from "./kit/litesvm-rpc";
import { keeperContext, keeperWorld } from "./kit/settle-world";
import { usdcContext, usdcKeeperWorld } from "./kit/usdc-world";

/** main.ts's wiring over a test context: the v5 builders, the voucher book, Pyth hourly; no sweep below 1,000 SOL. */
const wired = (base: CycleContext): CycleContext => ({
  ...base,
  settle: { ...base.settle, v5: SDK_V5_BUILDERS, vouchers: newVoucherBook(), sweepMinLamports: 10n ** 12n },
  pyth: hourly(createPythWatch("local", { alert: () => true })),
});

/** One cycle and the RPC methods it called. */
async function counted(ctx: CycleContext, chain: ChainRpc) {
  const from = chain.calls.length;
  const report = await runCycle(ctx, false);
  return { report, calls: chain.calls.slice(from) };
}

describe("an idle cycle's reads", () => {
  test("one getMultipleAccounts from the third cycle on; the keeper's balance from that batch", async () => {
    const kw = await keeperWorld();
    await openedCampaign(kw, kw.creator);
    const ctx = wired(keeperContext(kw));
    const first = await counted(ctx, kw.chain);
    expect(first.report).toMatchObject({ listed: true, readBatches: 1, openCampaigns: 1 });
    // The first listing recorded no count, so the second cycle lists the campaigns again (not the vouchers).
    const second = await counted(ctx, kw.chain);
    expect(second.calls.sort()).toEqual(["getMultipleAccounts", "getProgramAccounts"]);
    for (let i = 0; i < 3; i++) {
      const idle = await counted(ctx, kw.chain);
      expect(idle.calls).toEqual(["getMultipleAccounts"]);
      expect(idle.report).toMatchObject({ listed: false, readBatches: 1, openCampaigns: 1, counts: { resolved: 0 } });
      expect(BigInt(idle.report.keeperLamports)).toBe(BigInt(kw.client.svm.getBalance(kw.keeper.address)!));
      expect(BigInt(idle.report.exposureLamports) > 0n).toBe(true);
    }
    const once = ["getBalance", "getAccountInfo", "getMinimumBalanceForRentExemption", "getLatestBlockhash"];
    expect(kw.chain.calls.filter((m) => once.includes(m))).toEqual(["getMinimumBalanceForRentExemption"]);
  });

  test("a paid opening moves open_campaigns: the next cycle lists and reads the new campaign; then idle again", async () => {
    const kw = await keeperWorld();
    await openedCampaign(kw, kw.creator);
    const ctx = wired(keeperContext(kw));
    for (let i = 0; i < 3; i++) await counted(ctx, kw.chain);
    await openedCampaign(kw, kw.creator);
    const moved = await counted(ctx, kw.chain);
    expect(moved.report).toMatchObject({ listed: true, openCampaigns: 2, readBatches: 2 }); // its vault and metric
    expect(moved.calls.filter((m) => m === "getProgramAccounts")).toHaveLength(1);
    expect((await counted(ctx, kw.chain)).calls).toEqual(["getMultipleAccounts"]);
  });

  test("with a USDC mint: the rents once, the sweep's accounts in the head batch, one call a cycle", async () => {
    const w = await usdcKeeperWorld();
    const ctx = wired(usdcContext(w));
    for (let i = 0; i < 2; i++) await counted(ctx, w.chain);
    for (let i = 0; i < 2; i++) expect((await counted(ctx, w.chain)).calls).toEqual(["getMultipleAccounts"]);
    const rents = w.chain.calls.filter((m) => m === "getMinimumBalanceForRentExemption");
    expect(rents).toHaveLength(2); // the empty fee vault's and a token account's, once each
  });
});
