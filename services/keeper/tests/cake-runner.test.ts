/**
 * Purpose: the Cake duties never hold the keeper's cycle (Sprint 47's fix round; diff audit H1, red team H1)
 *          [ORCH 2026-11-24], on LiteSVM with the binary: 16 kind 19 Cakes are due at once and Pyth's service hangs
 *          (the posting stand-in held), yet the same cycle resolves a touched kind 0 campaign YES (inside its 60 s proof
 *          window), the next cycle starts at once and plans the Clock duties again (a kind 9 moment at the horizon's
 *          edge is armed on time), and its kick is skipped while the run is in flight; released, the run records the
 *          16 Cakes' 32 baselines. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { openedCampaign, readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { version } from "../../../tests/brot/p1-support";
import { later, openCake } from "../../../tests/brot/questions-cake-flow";
import { cakeWorld, Format, onGrid, Source } from "../../../tests/brot/questions-cake-kit";
import { expectOk, fundedWallet, now, setPriceAccount } from "../../../tests/brot/setup";
import { createCakeMemory } from "../src/cake-memory";
import { createCakeRunner } from "../src/cake-runner";
import type { ClockDuties } from "../src/clock-duty";
import { runCycle } from "../src/cycle";
import { standInPoster } from "./kit/cake-standin";
import { chainRpc } from "./kit/litesvm-rpc";
import { keeperContext, touchBtc } from "./kit/settle-world";

describe("the Cake duties never hold the cycle", () => {
  test("16 due Cakes and a hanging service: kind 0's YES lands, the next cycle plans at once, the run ends later", async () => {
    const w = await cakeWorld();
    const t0 = now(w.client);
    const subjects = [
      { source: Source.PythPrice, group: 0, feed: "SOL" as const },
      { source: Source.PythPrice, group: 1, feed: "ETH" as const },
    ];
    for (let i = 0n; i < 16n; i++) {
      const ask = { format: Format.Duel, subjects, deadlineAt: onGrid(t0 + 7n * P.DAY) + i * 300n, orderDesc: 0 };
      expectOk((await openCake(w, ask)).sent);
    }
    const slot = w.client.svm.getClock().slot;
    setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", {
      publishTime: now(w.client) - 5n,
      postedSlot: slot,
    });
    const { campaign } = await openedCampaign(w, w.creator, { expectedParamsVersion: await version(w) });
    later(w, 10n);
    touchBtc(w);
    const keeper = await fundedWallet(w, 10n);
    const ctx = keeperContext(w as never, { keeper, chain: chainRpc(w) });
    ctx.settle = { ...ctx.settle, enabled: false };
    const plans: number[] = [];
    ctx.clock = {
      plan: async () => (plans.push(Date.now()), 0),
      armed: () => [],
      status: () => ({ armed: [], reads: 0, landing: 0 }),
      reads: () => 0,
      stop: () => {},
    } satisfies ClockDuties;
    const stand = standInPoster(w, { hold: true });
    const deps = {
      memory: createCakeMemory(),
      alerter: null,
      price: {} as never,
      log: () => {},
      postProofs: stand.post,
    };
    ctx.cake = createCakeRunner(deps);

    const started = Date.now();
    const first = await runCycle(ctx, false);
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(first.counts.resolved).toBe(1);
    expect(readCampaign(w, campaign)).toMatchObject({ status: P.Status.InReview, outcome: P.Outcome.Yes });
    // The kick does not wait: the run reaches the held service a few ticks later (bounded wait).
    for (let i = 0; i < 400 && stand.asked.length === 0; i++) await new Promise((done) => setTimeout(done, 5));
    expect(stand.asked.length).toBe(1); // the run holds at the service, the cycle went on
    expect(first.cake).toBeNull(); // no run has finished yet

    await runCycle(ctx, false);
    expect(plans.length).toBe(2); // the next cycle planned the Clock duties at once
    expect(stand.asked.length).toBe(1); // its kick was skipped: one run at a time

    stand.release();
    await ctx.cake.idle();
    expect(ctx.cake.last()).toMatchObject({ duties: { cakes: 16, recorded: 32, failed: 0 } });
  }, 60_000);
});
