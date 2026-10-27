/**
 * Purpose: two settlements of added prizes from Sprint 26's review round, on the binary (V5-PROGRAM-SPEC 1.0.5 section
 *          5.5; Ronaldo's answers of 2026-10-27): the house cancels its own campaign and each sponsor gets its whole
 *          payment back, Brot keeping none of it; and a sponsor and a baker who turned their wallets into programs are
 *          still paid, so the campaign closes and Brot's parts are never held there for good (the runtime credits an
 *          executable account since SIMD-0162, active on mainnet since epoch 811 and on devnet since epoch 903).
 *          The helpers are in sponsor-settle-support.ts. Runs after the SBF build.
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { SettleMode, VoidReason } from "@brot/sdk/read";
import { buildCreatorCancelCampaign } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import { houseOpened } from "./free-openings";
import * as P from "./program";
import { addPrize, prizeParts, prizeWorld } from "./prizes";
import { balance, expectOk, send, type World } from "./setup";
import { closed, settleCampaign, settled, settleEntries, sponsored } from "./sponsor-settle-support";
import { resolveVoid, tallyAndFinalize } from "./vouchers";

/** `address` emptied and a program deployed at it: the test-only cpi-proxy, executable and owned by its loader. */
const becomeProgram = (w: World, address: Address) => w.client.svm.addProgramFromFile(address, P.CPI_PROXY_SO);

describe("an added prize through settlement: the review round's cases", () => {
  test("the house cancels its own campaign: each sponsor gets its whole payment back, Brot keeps none", async () => {
    const w = await prizeWorld();
    const { campaign } = await houseOpened(w, w.opener);
    const parts = prizeParts(w, campaign, 500n);
    expectOk(await addPrize(w, w.sponsor, campaign, 500n));
    // A team key cancels the house campaign before its first entry, as the house opener may.
    expectOk(await send(w, [await buildCreatorCancelCampaign({ canceller: w.team, campaign })]));
    const cancelled = { settle_mode: SettleMode.Refund, void_reason: VoidReason.CreatorCancelled };
    expect(readCampaign(w, campaign)).toMatchObject(cancelled);
    await settleCampaign(w, campaign);
    expect(await settled(w, campaign, w.sponsor)).toBe(parts.pot + parts.brot);
    expect(await closed(w, campaign)).toBe(0n);
  });

  test("a sponsor and a baker whose wallets became programs are still paid, and the campaign closes", async () => {
    const w = await prizeWorld();
    const { campaign, a, b } = await sponsored(w);
    expectOk(await join(w, w.baker, campaign, { side: P.Side.Yes, amount: P.SOL }));
    await resolveVoid(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address]);
    for (const wallet of [w.sponsor.address, w.baker.address]) becomeProgram(w, wallet);
    expect(w.client.svm.getAccount(w.sponsor.address)).toMatchObject({ exists: true, executable: true });
    const before = balance(w, w.baker.address);
    await settleEntries(w, campaign, [w.baker.address]);
    expect(balance(w, w.baker.address) - before).toBeGreaterThanOrEqual(P.SOL);
    await settleCampaign(w, campaign);
    expect(await settled(w, campaign, w.sponsor)).toBe(a.pot + a.brot);
    expect(await settled(w, campaign, w.second)).toBe(b.pot + b.brot);
    expect(await closed(w, campaign)).toBe(0n);
  });
});
