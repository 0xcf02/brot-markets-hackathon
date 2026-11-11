/**
 * Purpose: a USDC creator share held for a missing account survives two keeper restarts (red team RT-4, L-4; never
 *          reached by a pass before 2026-11-11). In USDC a payout to a missing account books nothing (`PayoutReserved`
 *          moves nothing and leaves the share due, V5-PROGRAM-SPEC §5.13), so the keeper's only memory of it is the
 *          in-process hold (usdc-state.ts), which a restart loses. Each restarted keeper simulates the step once, holds
 *          it again, sends nothing and never lands a reserve; once the creator opens its account, the next keeper pays
 *          the share exactly once and the campaign closes. On LiteSVM with Sprint 29's test mint.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";

import { readCampaign } from "../../../tests/brot/flows";
import { resolveNo } from "../../../tests/brot/free-openings";
import * as P from "../../../tests/brot/program";
import { expectOk } from "../../../tests/brot/setup";
import { fundUsdc, joinUsdc, openUsdc, USD, usdcBaker, usdcOf } from "../../../tests/brot/usdc-support";
import { ataOf, closeTokenAccount } from "../../../tests/brot/usdc-kit";
import { tallyAndFinalize } from "../../../tests/brot/vouchers";
import { runCycle } from "../src/cycle";
import { landedEvents, usdcContext, usdcKeeperWorld } from "./kit/usdc-world";

describe("RT-4: a held USDC creator share across keeper restarts", () => {
  test("two restarts hold it again and send nothing; once the account exists it is paid once and the campaign closes", async () => {
    const w = await usdcKeeperWorld();
    const opened = await openUsdc(w);
    expectOk(opened.sent);
    const { campaign } = opened;
    const loser = await usdcBaker(w);
    expectOk(await joinUsdc(w, w.baker, campaign, P.Side.No, 100n * USD));
    expectOk(await joinUsdc(w, loser, campaign, P.Side.Yes, 100n * USD));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address, loser.address]);
    const share = readCampaign(w, campaign).creator_share as bigint;
    expect(share > 0n).toBe(true);
    const kept = await usdcOf(w, w.creator.address);
    closeTokenAccount(w, await ataOf(w.creator.address, w.mint));

    const shareStep = `creatorShare:${campaign}`;
    for (let restart = 0; restart < 2; restart++) {
      const logs: Array<[string, Record<string, unknown>]> = [];
      const ctx = usdcContext(w, (event, fields) => void logs.push([event, fields]));
      const from = w.sent.length;
      for (let i = 0; i < 2; i++) await runCycle(ctx, false);
      // Held again by this process, once; nothing landed for it, and no reserve anywhere.
      expect(logs.filter(([e, f]) => e === "payout-held" && String(f.step).startsWith(shareStep)).length).toBe(1);
      expect((await landedEvents(w, from)).flat().some((e) => e.name === "PayoutReserved")).toBe(false);
      expect(w.client.svm.getAccount(campaign).exists).toBe(true);
      expect(readCampaign(w, campaign).creator_share_reserved).toBe(0n);
    }
    // The creator opens its account again: a third keeper pays the share once and closes the campaign.
    await fundUsdc(w, w.creator.address, kept);
    const ctx = usdcContext(w);
    for (let i = 0; i < 3 && w.client.svm.getAccount(campaign).exists; i++) await runCycle(ctx, false);
    expect(w.client.svm.getAccount(campaign).exists).toBe(false);
    expect((await usdcOf(w, w.creator.address)) - kept).toBe(share);
  });
});
