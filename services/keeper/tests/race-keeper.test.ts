/**
 * Purpose: the keeper alone drives a race (questions 85 and 86's shape, BTC and SOL) from its opening to its close on LiteSVM, in
 *          SOL and in USDC (Sprint 51, lane qs; QUESTION-FORMATS-SPEC 1.0.5 section 6.8), against lane qp's program: the keeper
 *          scans the minutes (a fake Pyth service, the posting stand-in of the Cake tests), records the first touch in its minute,
 *          the book closes one review window after it, `cake_resolve` is sent when the program would decide, and the pot is
 *          paid after its review window, BEFORE its deadline, to the last unit. A keeper that missed the first touch finds it
 *          again after a restart (no frontier) and replaces the later one the book holds; it never sends a later minute, so
 *          the program never answers `TouchNotEarlier`. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import { minuteOf } from "../../../tests/brot/questions-cake-flow";
import { FEEDS } from "../../../tests/brot/questions-cake-kit";
import { book, clockAt, E8, installLive, raceAsk, touch } from "../../../tests/brot/questions-new-kit";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, FIXTURE, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet } from "../../../tests/brot/setup";
import { USD, usdcBaker } from "../../../tests/brot/usdc-support";
import { potKeeperOn } from "./kit/pot-keeper";
import { hermesByHex } from "./kit/race-fixture";
import { getFrom, indexedOn, served } from "./kit/served";
import { readCake } from "../../../tests/brot/questions-cake-read";

const FORMATS = (1 << 2) | (1 << PotFormat.Race);
const HIT = 141n * E8; // SOL's target is US$140
const LOW = 119n * E8;

/** A race on BTC and SOL, opened, joined by two bakers, with the keeper's harness and a service that answers for it. */
type F = "BTC" | "SOL" | "ETH";
const BASE: Record<F, bigint> = { BTC: 85_000n * E8, SOL: LOW, ETH: 1_700n * E8 };

/**
 * `percent`: question 86's shape, three subjects (BTC, SOL, ETH) at +10% of their baselines: the keeper records the three
 * baselines at the first update after the opening, and only then may anyone join.
 */
async function opened(usdc: boolean, touches: (minute: bigint, feed: F) => bigint | null, percent = false) {
  const w = await potWorld({ formats: FORMATS });
  const state = { opens: 0n };
  const priceAt = (feed: F, minute: bigint) => touches(minute - state.opens, feed) ?? BASE[feed];
  const name = (is: (f: "BTC" | "ETH") => boolean): F => (is("BTC") ? "BTC" : is("ETH") ? "ETH" : "SOL");
  const k = await potKeeperOn(w, {
    priceAt: (fixture, at) =>
      priceAt(
        name((f) => fixture === FIXTURE[f]),
        at,
      ),
  });
  const service = hermesByHex((hex, minute) =>
    priceAt(
      name((f) => hex === FEEDS[f].id),
      minute,
    ),
  );
  k.deps.price = { hermes: service.client } as never;
  const feeds: F[] = percent ? ["BTC", "SOL", "ETH"] : ["BTC", "SOL"];
  let live = await installLive(w, feeds);
  const people = [
    usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n),
    usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n),
  ];
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], usdc);
  const targets = percent ? [1_000n, 1_000n, 1_000n] : [100_000n * E8, 140n * E8];
  const a = raceAsk(ask(w).deadlineAt, { feeds, targets, percent, usdc });
  const at = await openPot(w, a, "paid", percent ? {} : { extra: live });
  expectOk(at.sent);
  const pot = readPot(w, at.pot);
  state.opens = minuteOf(pot.opens_at as bigint);
  if (percent) {
    // Until every baseline is recorded the race takes no join: the keeper records them at the first update after the opening.
    clockAt(w, state.opens + 120n);
    await k.cycle();
    expect(readCake(w, at.cake).recorded).toBe(0b010101);
    live = await installLive(w, feeds); // fresh at the new clock
  }
  const unit = usdc ? 10n * USD : 1_000_000_000n;
  expectOk(await joinPot(w, people[0]!, at, 0, unit, { live }));
  expectOk(await joinPot(w, people[1]!, at, 1, 2n * unit, { live }));
  const accounts = [at.pot, at.vault, at.cake, at.question];
  return {
    w,
    k,
    at,
    people,
    wallets,
    before,
    accounts,
    usdc,
    service,
    opens: state.opens,
    deadline: pot.deadline_at as bigint,
  };
}

describe("the keeper drives a race", () => {
  for (const [usdc, percent] of [
    [false, false],
    [true, false],
    [false, true], // 86: a percent race of three subjects
    [true, true],
  ] as const) {
    test(`${percent ? "86, a percent race" : "85, an absolute race"} in ${usdc ? "USDC" : "SOL"}: the first touch recorded in its minute, the book closed, paid after its review window before the deadline`, async () => {
      const t0 = 1_200n; // SOL touches 20 minutes in
      const o = await opened(usdc, (m, feed) => (feed === "SOL" && m >= t0 ? HIT : null), percent);
      const { w, k, at } = o;
      clockAt(w, o.opens + 600n); // ten minutes in, nothing yet
      expect((await k.cycle()).report.recorded).toBe(0);
      expect(book(w, at).info).toBe(0n);
      clockAt(w, o.opens + t0 + 30n);
      expect((await k.cycle()).report.recorded).toBe(1);
      const first = book(w, at);
      expect([first.info, first.cake.records[1].event_at, first.closes]).toEqual([
        ...[o.opens + t0, o.opens + t0, o.opens + t0 + 30n + BigInt(first.hold)],
      ]);
      expect(Math.max(...o.service.asked.map(Number))).toBe(Number(o.opens + t0)); // never a minute past the touch
      // What the indexer and the route serve of the program's own events: the touch, in its minute, and nothing final yet.
      const recorded = await served(k, w, at.pot, "open");
      expect(recorded.view).toMatchObject({ kind: "race", first_touch_minute: String(o.opens + t0) });
      expect(recorded.view.book_closes_at).toBe(String(first.closes));
      expect([recorded.view.subjects[0].touch, recorded.view.subjects[1].touch.minute]).toEqual([
        null,
        String(o.opens + t0),
      ]);
      expect(recorded.winners).toBeNull();
      // Lane qw's two optional fields: the target's own exponent, and the book's close on the lists too.
      expect(recorded.view.subjects[1].target.exponent).toBe(-8);
      const listed = (await getFrom(await indexedOn(k), "/api/v1/pots?closed=false")).items[0];
      expect(listed.book_closes_at).toBe(String(first.closes));
      if (percent)
        expect(recorded.view.subjects.map((s: { target: { kind: string } }) => s.target.kind)).toEqual([
          "percent",
          "percent",
          "percent",
        ]);
      // Before its book closes the Cake is not resolved; at its close the keeper resolves it.
      expect((await k.cycle()).report.resolved).toBe(0);
      clockAt(w, first.closes);
      expect((await k.cycle()).report.resolved).toBe(1);
      const pot = readPot(w, at.pot);
      expect(pot.status).toBe(Status.InReview);
      expect(pot.resolved_at < o.deadline).toBe(true); // decided early, before the deadline
      // In review, as served: decided early (before the deadline), paying after the review window, SOL's subject the winner.
      const review = await served(k, w, at.pot, "in_review");
      expect(review.winners).toEqual([1]);
      expect(BigInt(review.resolved_at) < BigInt(o.deadline)).toBe(true);
      expect(BigInt(review.review_ends_at) > BigInt(review.resolved_at)).toBe(true);
      clockAt(w, (pot.review_ends_at as bigint) + 1n);
      for (let run = 0; run < 8 && !gone(w, at.pot); run++) await k.cycle();
      for (const account of o.accounts) expect(gone(w, account)).toBe(true);
      const closed = await served(k, w, at.pot, "closed");
      expect(closed).toMatchObject({ settle_mode: "Split", winners: [1] });
      expect(await total(w, o.wallets, o.accounts, usdc)).toEqual(o.before);
      expect(k.alerts.filter((a) => a.startsWith("pot_step_spent") || a.startsWith("race_scan_behind"))).toEqual([]);
      expect(k.logs.filter((e) => e.event === "pot-error" || e.event === "race-touch")).toEqual([]);
    }, 180_000);
  }

  test("a keeper that missed the first touch finds it after a restart and replaces the later one the book holds", async () => {
    const o = await opened(false, (m, feed) => (feed === "SOL" && m >= 900n ? HIT : null)); // the true first touch: minute 15
    const { w, k, at } = o;
    // Another actor recorded a LATER minute (20) meanwhile: the book holds it and has lowered its close.
    clockAt(w, o.opens + 1_230n);
    expectOk(await touch(w, at, 1, "SOL", o.opens + 1_200n, HIT));
    expect(book(w, at).info).toBe(o.opens + 1_200n);
    // The keeper has no frontier (a restart): it scans from the opening, asks for no minute past the book's, and records minute 15.
    k.deps.memory.race.clear();
    expect((await k.cycle()).report.recorded).toBe(1);
    const after = book(w, at);
    expect([after.info, after.cake.records[1].event_at]).toEqual([o.opens + 900n, o.opens + 900n]);
    expect(Math.max(...o.service.asked.map(Number))).toBeLessThanOrEqual(Number(o.opens + 1_200n));
    // The frontier passes the touch's minute only once the chain shows the touch: the next run reads that one minute for the
    // other subjects (the chain now shows the touch), and the run after it reads nothing new.
    await k.cycle();
    const asked = o.service.asked.length;
    await k.cycle();
    expect(o.service.asked.length).toBe(asked);
    expect(k.logs.filter((e) => e.event === "race-touch")).toEqual([]);
  }, 120_000);
});
