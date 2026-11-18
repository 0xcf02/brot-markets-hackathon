/**
 * Purpose: the regression proof's synthetic layer, beyond plain SOL (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint
 *          45's fix round): campaigns the deployed ELF opens and fills, then driven on both builds and compared, as in
 *          `regression-v5-synthetic.test.ts`:
 *          - a paid USDC campaign with a baker on each side and a sponsor's sealed entry in units, voided and resolved NO
 *            (the test's config switches USDC on, as `usdc-support.ts` does; devnet's is on since 2026-11-11);
 *          - a SOL campaign with a sponsor's added prize, a Turbo join and a voucher join, resolved NO (the kit's default
 *            features, which devnet's config also holds);
 *          - a one-sided pot, and a campaign with no entry.
 *          Needs the SBF build (devnet). Filter: `bun test tests/ -t "the regression proof, synthetic extras"`.
 * Version: 0.1.0
 * Sprint:  45 (the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { buildSponsorJoinCampaign } from "@brot/sdk/tx";

import { join, openPriceCampaign } from "./flows";
import { addPrize, prizeWorld } from "./prizes";
import * as P from "./program";
import { finish } from "./regression-v5-finish";
import { fork, onDeployed, resolveBoth, type How } from "./regression-v5-synthetic";
import { expectOk, fundedWallet, send } from "./setup";
import { turboJoin } from "./turbo-support";
import { joinUsdc, openUsdc, USD, usdcBaker, usdcWorld } from "./usdc-support";
import { load, spend } from "./vouchers";

async function usdc(how: How) {
  const { value, touched } = await onDeployed(async () => {
    const w = await usdcWorld();
    const { sent, campaign } = await openUsdc(w);
    expectOk(sent);
    expectOk(await joinUsdc(w, w.baker, campaign, P.Side.Yes, 10n * USD));
    expectOk(await joinUsdc(w, await usdcBaker(w), campaign, P.Side.No, 20n * USD));
    const sponsor = await usdcBaker(w);
    const sealed = await buildSponsorJoinCampaign({
      sponsor,
      campaign,
      metricAccount: P.BTC_USD_ACCOUNT,
      side: P.Side.No,
      entryUsd: 500n,
      maxLamports: 500n * USD,
      minReturnBps: 0,
      expectedEntryTotal: 0n,
      expectedParamsVersion: 0,
      joinIndex: 0,
      usdc: w.usdc,
    });
    expectOk(await send(w, [sealed]));
    return { w, campaign };
  });
  const p = await fork(value.w, touched);
  await resolveBoth(p, value.campaign, how);
  return finish(p, value.campaign);
}

/** A SOL campaign with an added prize, a Turbo join on YES and a voucher join on NO, resolved `how`. */
async function extras(how: How) {
  const { value, touched } = await onDeployed(async () => {
    const w = await prizeWorld();
    const opened = await openPriceCampaign(w, w.creator);
    expectOk(opened.sent);
    const { campaign } = opened;
    expectOk(await addPrize(w, w.sponsor, campaign, 500n));
    expectOk(await turboJoin(w, await fundedWallet(w), campaign, P.Side.Yes, P.SOL));
    expectOk(await load(w, w.voucherAuthority, w.baker.address, P.SOL));
    expectOk(await spend(w, w.baker, campaign, { side: P.Side.No }));
    return { w, campaign };
  });
  const p = await fork(value.w, touched);
  await resolveBoth(p, value.campaign, how);
  return finish(p, value.campaign);
}

/** A SOL campaign with bakers on `sides` (none: no entry), resolved `how`. */
async function sided(sides: number[], how: How) {
  const { value, touched } = await onDeployed(async () => {
    const w = await prizeWorld();
    const opened = await openPriceCampaign(w, w.creator);
    expectOk(opened.sent);
    for (const side of sides) expectOk(await join(w, await fundedWallet(w), opened.campaign, { side, amount: P.SOL }));
    return { w, campaign: opened.campaign as Address };
  });
  const p = await fork(value.w, touched);
  await resolveBoth(p, value.campaign, how);
  return finish(p, value.campaign);
}

describe("the regression proof, synthetic extras", () => {
  for (const how of ["stale", "no"] as const) {
    test(`USDC with a sealed entry in units, ${how}: settles the same`, async () => {
      expect(await usdc(how)).toContain("close_campaign");
    });
  }

  for (const how of ["no", "stale"] as const) {
    test(`an added prize, a Turbo join and a voucher join, ${how}: settle the same`, async () => {
      const trace = await extras(how);
      expect(trace.some((s) => s.startsWith("settle_sponsor_prize"))).toBe(true);
      expect(trace).toContain("close_campaign");
    });
  }

  test("a one-sided pot and a campaign with no entry settle the same", async () => {
    expect(await sided([P.Side.No, P.Side.No], "no")).toContain("close_campaign");
    expect(await sided([], "no")).toContain("close_campaign");
    expect(await sided([], "stale")).toContain("close_campaign");
  });
});
