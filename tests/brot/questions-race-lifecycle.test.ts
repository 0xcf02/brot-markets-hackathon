/**
 * Purpose: a race from its opening to its close (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1 and 6.8; Sprint 51 fix round, coordinator
 *          M3 and the Definition of Done), through the binary in LiteSVM, in SOL and in USDC: a race decided early is paid after
 *          its review window with no team act and before the deadline (`pot_finalize` refused one second before the window
 *          ends, taken at its end); question 86, the percent race, from its baselines (no join and no touch before them) through
 *          a touch, the book, the review and the settlement, the pot closed to the unit; and a baseline at or below zero, which
 *          voids it as a technical failure (`StaleFeed`, Sprint 52; F10 and F11 keep the outside cause until Ronaldo decides). Needs the SBF build. Filter: `bun test tests/ -t "race lifecycle"`.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { readCake } from "./questions-cake-read";
import { joinPot } from "./questions-pot-flow";
import { E8, readPot } from "./questions-pot-kit";
import {
  clockAt,
  closeOut,
  installLive,
  LIVE,
  openRace,
  recordPrices,
  resolveAtClose,
  touch,
} from "./questions-new-kit";
import { expectError, expectOk, fundedWallet, now } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

const wallet = (w: Awaited<ReturnType<typeof openRace>>["w"], usdc: boolean) =>
  usdc ? usdcBaker(w) : fundedWallet(w, 1_000n);

describe("race lifecycle", () => {
  for (const usdc of [false, true]) {
    const label = usdc ? "USDC" : "SOL";
    const unit = usdc ? 10n * USD : P.SOL;

    test(`decided early, paid after its review window with no team act, before the deadline (${label})`, async () => {
      const r = await openRace({ usdc });
      const { w, at, opens, deadline } = r;
      const bakers = [await wallet(w, usdc), await wallet(w, usdc)];
      expectOk(await joinPot(w, bakers[0]!, at, 1, 2n * unit, { live: r.live }));
      expectOk(await joinPot(w, bakers[1]!, at, 2, unit, { live: r.live }));
      const t = opens + 1_200n;
      clockAt(w, t + 30n);
      expectOk(await touch(w, at, 1, "SOL", t, 141n * E8));
      expectOk(await resolveAtClose(w, at));
      const pot = readPot(w, at.pot);
      // Resolved, and its review window ends, before the deadline: the book closed one window after the touch.
      expect(readCake(w, at.cake).state).toBe(1);
      expect((pot.review_ends_at as bigint) < deadline).toBe(true);
      expect(now(w.client) < deadline).toBe(true);
      await closeOut(w, at, bakers, usdc, { lapse: true });
    });

    test(`question 86, the percent race: no join and no touch before the baselines, then a touch, the review and the close (${label})`, async () => {
      const r = await openRace({ usdc, percent: true });
      const { w, at, opens } = r;
      const bakers = [await wallet(w, usdc), await wallet(w, usdc)];
      expectError(await joinPot(w, bakers[0]!, at, 1, unit, { live: r.live }), "BaselineNotRecorded");
      clockAt(w, opens + 700n);
      expectError(await touch(w, at, 1, "SOL", opens + 600n, 132n * E8), "BaselineNotRecorded");
      clockAt(w, opens + 10n);
      expectOk(await recordPrices(w, at, 0, [LIVE.BTC, LIVE.SOL], r.feeds));
      await installLive(w, r.feeds);
      expectOk(await joinPot(w, bakers[0]!, at, 1, 2n * unit, { live: r.live }));
      expectOk(await joinPot(w, bakers[1]!, at, 0, unit, { live: r.live }));
      const t = opens + 1_800n;
      clockAt(w, t + 30n);
      // +10% of US$119.22 is US$131.14: US$130 is short of it, US$132 is past it.
      expectError(await touch(w, at, 1, "SOL", t, 130n * E8), "TouchNotReached");
      expectOk(await touch(w, at, 1, "SOL", t, 132n * E8));
      expectOk(await resolveAtClose(w, at));
      const cake = readCake(w, at.cake);
      expect([cake.state, cake.winners, cake.event_at]).toEqual([1, 0b010, t]);
      await closeOut(w, at, bakers, usdc);
    });
  }

  test("a baseline at or below zero voids the percent race as a technical failure (StaleFeed, everything back); no touch is taken against it", async () => {
    const r = await openRace({ percent: true });
    const { w, at, opens } = r;
    clockAt(w, opens + 10n);
    const sent = await recordPrices(w, at, 0, [LIVE.BTC, 0n], r.feeds);
    console.log("a zero baseline is recorded:", sent.ok ? "yes" : sent.error);
    expectOk(sent);
    clockAt(w, opens + 700n);
    expectError(await touch(w, at, 1, "SOL", opens + 600n, 132n * E8), "TouchNotReached");
    expectOk(await resolveAtClose(w, at));
    const cake = readCake(w, at.cake);
    expect([cake.state, cake.void_reason]).toEqual([2, P.VoidReason.StaleFeed]);
  });
});
