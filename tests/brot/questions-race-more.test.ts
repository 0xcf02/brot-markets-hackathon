/**
 * Purpose: F8 "a race" on Pyth prices, the join, the percent baselines and the shape (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4,
 *          6.8 and 15; Sprint 51), split out of `questions-race.test.ts`: the join's accounts, buffer, exponent and freshness and
 *          the lock a touch makes; a race on percent targets; the shape's refusals; and the birth's account check. Needs the SBF
 *          build. Filter: `bun test tests/ -t "race join"`.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { minuteOf, postPrice } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { joinPot } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import {
  book,
  clockAt,
  installLive,
  LIVE,
  raceAsk,
  recordPrices,
  resolveAtClose,
  sponsoredOf,
  touch,
} from "./questions-new-kit";
import { FEEDS, FORMATS, opened, resolveNow, SOL_HIT, TARGETS, expectKeys } from "./questions-race-kit";
import { expectError, expectOk, fundedWallet, now, setPriceAccount, setTime } from "./setup";

describe("race join", () => {
  test("the join: the subjects' accounts, the buffer around each target, and the lock a touch makes", async () => {
    const { w, at, live, opens } = await opened();
    const baker = await fundedWallet(w, 100n);
    expectKeys(await joinPot(w, baker, at, 0, P.SOL));
    expectError(await joinPot(w, baker, at, 0, P.SOL, { live: [live[0]!, live[0]!] }), "MetricAccountMismatch");
    // SOL at US$139.5, within 1% of its US$140 target: refused; at US$130, accepted.
    await installLive(w, ["SOL"], { SOL: 139n * E8 + 50_000_000n });
    expectError(await joinPot(w, baker, at, 0, P.SOL, { live }), "JoinBufferRefused");
    await installLive(w, ["SOL"], { SOL: 130n * E8 });
    expectOk(await joinPot(w, baker, at, 0, P.SOL, { live }));
    // A price whose exponent is not the recorded one.
    await installLive(w, ["SOL"]);
    clockAt(w, opens + 900n);
    expectOk(await touch(w, at, 1, "SOL", opens + 600n, SOL_HIT));
    expectError(await joinPot(w, baker, at, 0, P.SOL, { live }), "PotLocked");
  });

  test("a race on percent targets: no join and no touch before its baselines; a baseline stale or never made voids as the house's", async () => {
    const { w, at, live, opens } = await opened({ percent: true });
    expectOk(at.sent);
    const baker = await fundedWallet(w, 100n);
    expectError(await joinPot(w, baker, at, 0, P.SOL, { live }), "BaselineNotRecorded");
    expectError(await touch(w, at, 1, "SOL", opens + 600n, 140n * E8), "BaselineNotRecorded");
    expectOk(await recordPrices(w, at, 0, [LIVE.BTC, LIVE.SOL], FEEDS));
    expectOk(await joinPot(w, baker, at, 0, P.SOL, { live }));
    // +10% of US$119.22 is US$131.14: 130 is short of it, 132 is past it.
    clockAt(w, opens + 900n);
    expectError(await touch(w, at, 1, "SOL", opens + 600n, 130n * E8), "TouchNotReached");
    expectOk(await touch(w, at, 1, "SOL", opens + 600n, 132n * E8));
    expectOk(await resolveAtClose(w, at));
    expect(readCake(w, at.cake).winners).toBe(0b010);

    // A stale baseline: StaleFeed, the house's failure, without waiting for the book.
    const stale = await opened({ percent: true });
    expectOk(await recordPrices(stale.w, stale.at, 0, [LIVE.BTC, LIVE.SOL], FEEDS, 61n));
    expectOk(await resolveNow(stale));
    expect([readCake(stale.w, stale.at.cake).state, readCake(stale.w, stale.at.cake).void_reason]).toEqual([
      2,
      P.VoidReason.StaleFeed,
    ]);

    // A baseline nobody made inside its day: MissedWindow.
    const missed = await opened({ percent: true });
    expectError(await resolveNow(missed), "NotResolvableYet");
    clockAt(missed.w, missed.opens + 86_400n + 1n);
    expectOk(await resolveNow(missed));
    expect(readCake(missed.w, missed.at.cake).void_reason).toBe(P.VoidReason.MissedWindow);
  });

  test("the shape: a target of zero, two subjects at least, absolute and percent not mixed, targets in the subjects' order", async () => {
    const w = await potWorld({ formats: FORMATS });
    const live = await installLive(w, FEEDS);
    const deadline = ask(w).deadlineAt;
    const open = async (a: ReturnType<typeof raceAsk>, extra = live) => (await openPot(w, a, "paid", { extra })).sent;
    expectError(await open(raceAsk(deadline, { feeds: FEEDS, targets: [0n, 140n * E8] })), "CakeContentInvalid");
    expectError(await open(raceAsk(deadline, { feeds: ["BTC"], targets: [TARGETS[0]!] })), "CakeContentInvalid");
    expectError(await open(raceAsk(deadline, { feeds: FEEDS, targets: [...TARGETS, 1n] })), "CakeContentInvalid");
    const mixed = raceAsk(deadline, { feeds: FEEDS, targets: TARGETS });
    mixed.marks = [{ field: 0 }, { field: 1 }];
    expectError(await open(mixed), "CakeContentInvalid");
    // A target already touched, or beyond the tenfold of the live price, decides or empties an answer.
    expectError(
      await open(raceAsk(deadline, { feeds: FEEDS, targets: [TARGETS[0]!, 119n * E8] })),
      "AnswerCertainAtBirth",
    );
    expectError(
      await open(raceAsk(deadline, { feeds: FEEDS, targets: [TARGETS[0]!, 5_000n * E8] })),
      "AnswerImpossibleAtBirth",
    );
    expectKeys(await open(raceAsk(deadline, { feeds: FEEDS, targets: TARGETS }), []));
    // A way down: SOL falling to US$100.
    const down = raceAsk(deadline, { feeds: FEEDS, targets: [TARGETS[0]!, 100n * E8], down: [false, true] });
    expectOk(await open(down));
  });

  test("the join reads each sponsored account's exponent and freshness: another exponent and a stale price are refused", async () => {
    const { w, at, live } = await opened();
    const baker = await fundedWallet(w, 100n);
    const sol = await sponsoredOf("SOL");
    const clock = w.client.svm.getClock();
    const fresh = { publishTime: clock.unixTimestamp - 5n, postedSlot: clock.slot };
    setPriceAccount(w.client, sol, FIXTURE.SOL, { ...fresh, exponent: -9 });
    expectError(await joinPot(w, baker, at, 0, P.SOL, { live }), "PriceExponentChanged");
    setPriceAccount(w.client, sol, FIXTURE.SOL, { publishTime: clock.unixTimestamp - 600n, postedSlot: clock.slot });
    expectError(await joinPot(w, baker, at, 0, P.SOL, { live }), "JoinPriceStale");
    setPriceAccount(w.client, sol, FIXTURE.SOL, fresh);
    expectOk(await joinPot(w, baker, at, 0, P.SOL, { live }));
  });

  test("the shape: a race takes no order flag, and a count takes it as its direction", async () => {
    const w = await potWorld({ formats: FORMATS | (1 << PotFormat.HowMany) });
    const live = await installLive(w, FEEDS);
    const race = { ...raceAsk(ask(w).deadlineAt, { feeds: FEEDS, targets: TARGETS }), orderDesc: 1 };
    expectError((await openPot(w, race, "paid", { extra: live })).sent, "CakeContentInvalid");
    const count = (orderDesc: number) =>
      ask(w, { format: PotFormat.HowMany, answerCount: 3, values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 0n], orderDesc });
    expectOk((await openPot(w, count(1), "paid")).sent);
  });

  test("the first whole minute: a touch of the minute before the pot existed is refused, the first minute at or after the opening is taken", async () => {
    const w = await potWorld({ formats: FORMATS });
    setTime(w.client, now(w.client) + 37n);
    const live = await installLive(w, FEEDS);
    const at = await openPot(w, raceAsk(ask(w).deadlineAt, { feeds: FEEDS, targets: TARGETS }), "paid", {
      extra: live,
    });
    expectOk(at.sent);
    // `opens_at` is floored to the minute: it names a minute that began 37 s before the pot existed.
    const opens = minuteOf(readPot(w, at.pot).opens_at as bigint);
    clockAt(w, opens + 200n);
    expectError(await touch(w, at, 1, "SOL", opens, SOL_HIT), "RecordOutOfWindow");
    expectOk(await touch(w, at, 1, "SOL", opens + 60n, SOL_HIT));
    expect(book(w, at).info).toBe(opens + 60n);
  });

  test("the birth: an absolute race refuses a price account that is not the feed's own sponsored one", async () => {
    const w = await potWorld({ formats: FORMATS });
    const live = await installLive(w, FEEDS);
    // Right owner, right feed, another address, showing the price far below the target that the real account is near.
    const other = await postPrice(w, FIXTURE.SOL, { price: LIVE.SOL, publishTime: now(w.client) - 5n });
    const a = raceAsk(ask(w).deadlineAt, { feeds: FEEDS, targets: TARGETS });
    expectError((await openPot(w, a, "paid", { extra: [live[0]!, other] })).sent, "MetricAccountMismatch");
    expectOk((await openPot(w, a, "paid", { extra: live })).sent);
  });
});
