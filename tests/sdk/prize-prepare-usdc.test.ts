/**
 * Purpose: an added prize on a USDC campaign, prepared by `prepareSponsorPrize` and landed on the binary (2026-11-11,
 *          the founders' go; the program's `prize_charge` since Sprint 29): `usd × 10^6` units with no price read, the
 *          bound signed the charge itself, the sponsor's own USDC account checked before anything is built (`funds`),
 *          the token tail, the debit's units apart from its lamports (the rent and the fee only), the summary of the
 *          bytes trusted; then the units moved from the sponsor's account into the campaign's token vault, split at the
 *          campaign's rate. The creator's own prize from its minimum entry in whole US$.
 *          Filter: `bun test tests/ -t "a USDC campaign's added prize"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11). Needs the SBF build.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";
import { createSolanaRpc, signTransactionMessageWithSigners } from "@solana/kit";

import { prepareSponsorPrize, type PreparedSponsorPrize } from "@brot/sdk/tx";

import { readCampaign } from "../brot/flows";
import { openUsdc, USD, usdcBaker, usdcOf, usdcWorld, vaultUnits } from "../brot/usdc-support";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

function ready(p: PreparedSponsorPrize): Extract<PreparedSponsorPrize, { ok: true }> {
  if (p.ok) return p;
  const why =
    p.stage === "check"
      ? p.check.refusal.errorName
      : p.stage === "funds"
        ? p.funds.problem
        : (p.simulation.errorName ?? String(p.simulation.err));
  throw new Error(`not ready, stopped at the ${p.stage}: ${why}`);
}

describe("a USDC campaign's added prize", () => {
  test("US$500 in units from the sponsor's USDC account, no price read, landed into the token vault", async () => {
    const w = await usdcWorld();
    const opened = await openUsdc(w);
    const { campaign } = opened;
    const sponsor = await usdcBaker(w, 600n * USD);
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const prepared = ready(await prepareSponsorPrize({ rpc: client, sponsor, campaign, usd: 500n }));
    const units = 500n * USD;
    expect(prepared.check.charge).toMatchObject({ paid: units, price: 0n, exponent: 0 });
    expect(prepared.maxLamports).toBe(units); // exact: no margin in USDC
    expect(prepared.debit).toMatchObject({
      payment: 0n,
      maxPayment: 0n,
      usdc: { mint: w.mint, units, maxUnits: units },
    });
    expect(prepared.debit.total).toBe(prepared.debit.rent + prepared.debit.networkFee);
    expect(prepared.summary.trusted).toBe(true);
    // The bytes' words say what a SOL prize's do (the reviews): the split, the creator's floor, the rent; the bound in units.
    const said = prepared.summary.lines.join(" ");
    for (const words of [
      "USDC campaign",
      "of it the pot part and",
      "below the campaign's minimum entry",
      "PrizeSponsor",
    ])
      expect(said).toContain(words);
    expect(prepared.summary.unitsAtMost).toBe(units);
    const vaultBefore = await vaultUnits(w, campaign);
    const signed = await signTransactionMessageWithSigners(prepared.message);
    expect(isFailedTransaction(w.client.svm.sendTransaction(signed))).toBe(false);
    expect(await usdcOf(w, sponsor.address)).toBe(100n * USD);
    expect((await vaultUnits(w, campaign)) - vaultBefore).toBe(units);
    const c = readCampaign(w, campaign);
    const pot = (units * BigInt(c.sponsor_prize_bps as number)) / 10_000n;
    expect(c).toMatchObject({ sponsors_open: 1, sponsor_prize_lamports: pot, sponsor_brot_lamports: units - pot });
  });

  test("a sponsor whose USDC account cannot pay stops before anything is built", async () => {
    const w = await usdcWorld();
    const { campaign } = await openUsdc(w);
    const poor = await usdcBaker(w, 20n * USD); // a faucet's worth
    rpc = startFakeRpc(w);
    const p = await prepareSponsorPrize({ rpc: createSolanaRpc(rpc.url), sponsor: poor, campaign, usd: 500n });
    expect(p.ok).toBe(false);
    expect(p.stage === "funds" && [p.funds.problem, p.funds.need, p.funds.have]).toEqual([
      "NotEnoughUnits",
      500n * USD,
      20n * USD,
    ]);
  });
});
