/**
 * Purpose: the keeper settles a USDC campaign that carries an added prize in USDC (2026-11-11, the founders' go for
 *          USDC prizes): the prize added through the SDK's own preparation, two bakers, the resolution; then the keeper's
 *          own cycles tally, finalize, pay the entries, settle the prize (its record closed, its rent back), collect the
 *          fee and close, with Brot's part of the prize reaching the fee vault's token account and the campaign's token
 *          vault left empty. On LiteSVM with Sprint 29's test mint.
 * Version: 0.1.1 (the prize's send is checked by the result's type, 2026-11-24: its text carries a random signature,
 *          which held the letters "err" once, CI run 45234706624; 0.1.0)
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import { createSolanaRpc, signTransactionMessageWithSigners } from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";
import { prizeSponsorAddress } from "@brot/sdk/read";
import { prepareSponsorPrize } from "@brot/sdk/tx";

import { readCampaign } from "../../../tests/brot/flows";
import { resolveNo } from "../../../tests/brot/free-openings";
import * as P from "../../../tests/brot/program";
import { expectOk, setTime } from "../../../tests/brot/setup";
import { joinUsdc, openUsdc, USD, usdcBaker, vaultToken } from "../../../tests/brot/usdc-support";
import { feeVaultTokenPda, tokenBalance } from "../../../tests/brot/usdc-kit";
import { startFakeRpc } from "../../../tests/sdk/fake-rpc";
import { runCycle } from "../src/cycle";
import { SDK_V5_BUILDERS } from "../src/v5-builders";
import { usdcContext, usdcKeeperWorld } from "./kit/usdc-world";

describe("the keeper settles a USDC campaign with an added USDC prize", () => {
  test("the prize settles, Brot's part reaches the fee vault's token account, the campaign closes empty", async () => {
    const w = await usdcKeeperWorld();
    const opened = await openUsdc(w);
    expectOk(opened.sent);
    const { campaign } = opened;
    const sponsor = await usdcBaker(w, 500n * USD);
    const fake = startFakeRpc(w);
    try {
      const prepared = await prepareSponsorPrize({ rpc: createSolanaRpc(fake.url), sponsor, campaign, usd: 500n });
      if (!prepared.ok) throw new Error(`not ready: ${prepared.stage}`);
      const sent = w.client.svm.sendTransaction(await signTransactionMessageWithSigners(prepared.message));
      if (isFailedTransaction(sent)) throw new Error(`the prize was refused: ${sent.toString()}`);
    } finally {
      fake.close();
    }
    const brot = readCampaign(w, campaign).sponsor_brot_lamports as bigint;
    expect(brot > 0n).toBe(true);
    const loser = await usdcBaker(w);
    expectOk(await joinUsdc(w, w.baker, campaign, P.Side.No, 100n * USD));
    expectOk(await joinUsdc(w, loser, campaign, P.Side.Yes, 100n * USD));
    await resolveNo(w, campaign);
    const feeToken = await feeVaultTokenPda(w.mint);
    const feeBefore = tokenBalance(w, feeToken);
    const logs: string[] = [];
    const ctx = usdcContext(w, (event, fields) => void logs.push(`${event} ${JSON.stringify(fields)}`));
    ctx.settle.v5 = SDK_V5_BUILDERS; // as main.ts gives them: the sponsor prize's step is a v5 builder's
    await runCycle(ctx, false); // the tallies
    setTime(w.client, (readCampaign(w, campaign).review_ends_at as bigint) + 1n);
    for (let i = 0; i < 4 && w.client.svm.getAccount(campaign).exists; i++) await runCycle(ctx, false);
    if (w.client.svm.getAccount(campaign).exists) console.log(logs.slice(-12).join("\n"));
    expect(w.client.svm.getAccount(campaign).exists).toBe(false);
    expect(w.client.svm.getAccount(await prizeSponsorAddress(campaign, sponsor.address)).exists).toBe(false);
    expect(w.client.svm.getAccount(await vaultToken(campaign)).exists).toBe(false);
    // Brot's part of the prize is in what the fee vault's token account received at close, beside the fee.
    expect(tokenBalance(w, feeToken) - feeBefore >= brot).toBe(true);
  });
});
