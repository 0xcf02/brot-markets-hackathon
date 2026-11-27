/**
 * Purpose: the race's walk (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.8 and 15, I24 and I25; Sprint 51 fix round, rewritten in Sprint 52,
 *          part B): a seeded, bounded and reproducible walk over orders of `cake_record` and of joins on a race of two, three or four
 *          subjects on Pyth prices, absolute or percent (SOL downward), by any of four wallets (a record carries no signer): every
 *          kind (`what` 0 to 5 and an unknown one), a mask of one subject, another, both or none, an `at` that is not zero, touches
 *          short of their target, late, in another exponent or outside the question, minutes before the opening, at it, on the first
 *          whole minute, inside the question, at the deadline and past it, liveness records before, at and inside the window and
 *          past it, percent baselines taken inside the walk, and the Clock jumping to the deadline, past the grace, past the book's
 *          close. After every operation the Cake is what the model (`questions-race-walk-kit.ts`, from the specification's rule) says: the
 *          program took exactly what the model took, `recorded` and the three liveness masks equal the model's, `book_closes_at` moved
 *          at most once and only down (I24), `info_at` is the earliest minute taken, the pot's books equal its vault (I25), and
 *          `cake_resolve` waits exactly when the model says it waits. The result is the earliest provable touch, or "none" with every feed
 *          proven alive, or a void by a failure present; a void returns every wallet to its start, and an earlier provable touch that
 *          came after the book closed goes through stage 2. Needs the SBF build. Filter: `bun test tests/ -t "race walk"`.
 *          `BROT_WALK_SEEDS` sets the seeds (default 48).
 * Version: 0.3.0 (Sprint 52, part B)
 * Sprint:  51 (a race, when, how many and a ranking); 52
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { cakeLive, readCake } from "./questions-cake-read";
import { booksEqualVault, joinPot } from "./questions-pot-flow";
import { ask, FIXTURE, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { book, clockAt, installLive, LIVE, raceAsk } from "./questions-new-kit";
import { finish, stageTwo, type Run } from "./questions-race-walk-end";
import { as, ABS, FEED_SETS, isDown, Model, priceFor, rng } from "./questions-race-walk-kit";
import { balance, expectError, expectOk, fundedWallet, send } from "./setup";

const SEEDS = Number(process.env.BROT_WALK_SEEDS ?? 48);
const OPS = 28;

async function walk(seed: number) {
  const next = rng(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const feeds = FEED_SETS[seed % 3]!;
  const n = feeds.length;
  const percent = seed % 2 === 0;
  const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.Race) });
  const live = await installLive(w, feeds);
  const targets = feeds.map((f) => (percent ? 1_000n : ABS[f]!));
  const a = raceAsk(ask(w).deadlineAt, { feeds, targets, percent, down: feeds.map(isDown) });
  const at = await openPot(w, a, "paid", percent ? {} : { extra: live });
  expectOk(at.sent);
  const pot = readPot(w, at.pot);
  const cake0 = readCake(w, at.cake);
  const opens = minuteOf(pot.opens_at as bigint);
  const deadline = pot.deadline_at as bigint;
  const entriesClose = pot.entries_close_at as bigint;
  const grace = BigInt(cake0.price_grace_secs as number);
  const firstMinute = (((cake0.created_at as bigint) + 59n) / 60n) * 60n;
  const m = new Model(n, percent, { opens, deadline, hold: BigInt(cake0.book_hold_secs), grace });
  const bakers = [await fundedWallet(w, 100n), await fundedWallet(w, 100n), await fundedWallet(w, 100n)];
  const senders = [w.client.payer, await fundedWallet(w, 10n), await fundedWallet(w, 10n), await fundedWallet(w, 10n)];
  const start = bakers.map((b) => balance(w, b.address));
  let clock = opens + 100n;
  clockAt(w, clock);
  const record = (what: number, mask: number, proofs: Awaited<ReturnType<typeof proofsAt>>, atArg = 0n) =>
    send(as(w, senders[pick(4)]!), [cakeRecordIx(at.cake, at.pot, what, mask, proofs, atArg)]);
  const subjectsOf = (mask: number) => feeds.map((_, i) => i).filter((i) => mask & (1 << i));
  const proofsOf = (named: number[], t: bigint, gap: bigint, odd: boolean, hit: boolean) =>
    proofsAt(
      w,
      t,
      named.map((i) => [FIXTURE[feeds[i]!], hit ? priceFor(percent, feeds[i]!, true) : LIVE[feeds[i]!]]),
      gap,
      odd ? -9 : undefined,
    );
  // What is missing and recordable now (the walk's end): a baseline, then a liveness record, as a wallet would make them.
  const help = async (c: bigint) => {
    if (percent && c <= opens + grace && m.base.some((b) => !b)) {
      const named = m.base.map((b, i) => (b ? -1 : i)).filter((i) => i >= 0);
      const proofs = await proofsAt(
        w,
        opens,
        named.map((i) => [FIXTURE[feeds[i]!], LIVE[feeds[i]!]]),
      );
      expect(m.offerBase(named, c, true)).toBe(true);
      expectOk(
        await record(
          0,
          named.reduce((x, i) => x | (1 << i), 0),
          proofs,
        ),
      );
    }
    const t = c < deadline ? deadline + 10n : c;
    clockAt(w, t);
    for (let i = 0; i < n; i++)
      if (!m.live[i]!.made && t <= deadline + grace) {
        expect(m.offerLive(i, t, { fresh: true, normal: true })).toBe(true);
        expectOk(await record(5, 1 << i, await proofsOf([i], deadline, 2n, false, false)));
      }
  };
  // A percent race takes its baselines inside the walk: most seeds start with all of them, the others wait for a draw of what 0.
  if (percent && next() < 0.8) {
    const all = feeds.map((_, i) => i);
    const proofs = await proofsAt(
      w,
      opens,
      all.map((i) => [FIXTURE[feeds[i]!], LIVE[feeds[i]!]]),
    );
    expect(m.offerBase(all, clock, true)).toBe(true);
    expectOk(await record(0, (1 << n) - 1, proofs));
  }
  const run: Run = { w, at, m, feeds, percent, opens, deadline, bakers, start, next, help };
  const entered = new Set<number>();
  let resolved = false;
  for (let op = 0; op < OPS; op++) {
    const j = next();
    const jump =
      j < 0.45
        ? clock + BigInt(pick(300))
        : j < 0.57
          ? deadline + BigInt(pick(3) - 1)
          : j < 0.63
            ? deadline + grace + BigInt(pick(3) - 1)
            : j < 0.71
              ? m.closes + BigInt(pick(3) - 1)
              : j < 0.82
                ? clock + 50_000n
                : clock + BigInt(60 * pick(30));
    // After the result the Clock stays where it is: the review window runs, and every record is refused.
    if (!resolved && jump > clock) clock = jump;
    clockAt(w, clock);
    const s = pick(n);
    const r = next();
    const d = next();
    const minute =
      d < 0.45
        ? firstMinute + 60n * BigInt(pick(40))
        : d < 0.55
          ? opens
          : d < 0.65
            ? firstMinute - 60n * BigInt(pick(2))
            : d < 0.8
              ? deadline - 60n * BigInt(pick(5))
              : d < 0.9
                ? deadline + 60n * BigInt(1 + pick(5))
                : opens - 60n * BigInt(1 + pick(3));
    const bad = { stale: next() < 0.15, odd: next() < 0.08, hit: next() < 0.8, off: next() < 0.04, at: next() < 0.06 };
    const staleBase = bad.stale && next() < 0.25;
    const two = next() < 0.15 ? (1 << s) | (1 << ((s + 1 + pick(n - 1)) % n)) : 1 << s;
    const mask = next() < 0.03 ? 0 : two;
    const named = subjectsOf(mask);
    const gap = bad.stale ? 61n : 2n;
    const what =
      r < 0.42
        ? 3
        : r < 0.52
          ? 5
          : r < 0.56
            ? 0
            : r < 0.59
              ? 1
              : r < 0.62
                ? 2
                : r < 0.65
                  ? 4
                  : r < 0.68
                    ? next() < 0.5
                      ? 6
                      : 255
                    : r < 0.9
                      ? 3
                      : -1;
    let sent;
    let expected: boolean;
    if (what === -1) {
      await installLive(w, feeds);
      const who = pick(3);
      sent = await joinPot(w, bakers[who]!, at, pick(n + 1), P.SOL, { live });
      expected = !resolved && m.info === 0n && clock < entriesClose && (!percent || m.base.every(Boolean));
      if (sent.ok) entered.add(who);
    } else if (what === 3) {
      const proofs = await proofsOf(named.length ? named : [s], minute, gap, bad.odd, bad.hit);
      sent = await record(3, mask, proofs.slice(0, 1), bad.off ? minute + 7n : minute);
      const provable = named.length === 1 && bad.hit && !bad.stale && !bad.odd && !bad.off;
      expected =
        !resolved && m.offer(named[0] ?? s, minute, clock, provable && minute >= firstMinute && minute <= deadline);
    } else if (what === 5) {
      const proofs = await proofsOf(named.length ? named : [s], deadline, gap, bad.odd, false);
      sent = await record(5, mask, proofs.slice(0, 1), bad.at ? 60n : 0n);
      expected =
        !resolved &&
        named.length === 1 &&
        !bad.at &&
        m.offerLive(named[0]!, clock, { fresh: !bad.stale, normal: !bad.odd });
    } else if (what === 0) {
      const proofs = await proofsAt(
        w,
        opens,
        named.map((i) => [FIXTURE[feeds[i]!], LIVE[feeds[i]!]]),
        staleBase ? 61n : 2n,
      );
      sent = await record(0, mask, proofs);
      expected = !resolved && percent && named.length > 0 && m.offerBase(named, clock, !staleBase);
    } else {
      const proofs = what === 2 || what === 4 ? [] : await proofsOf([s], deadline, 2n, false, false);
      sent = await record(what, mask || 1 << s, proofs);
      expected = false;
    }
    expect([op, what, sent.ok]).toEqual([op, what, expected]);
    const now = book(w, at);
    // I24: the close moved at most once, only down, only by the first touch; `info_at` is the earliest minute taken; `recorded` and
    // the liveness masks are the model's.
    expect([now.closes, now.info, m.moved <= 1, now.cake.recorded]).toEqual([m.closes, m.info, true, m.recorded]);
    for (let i = 0; i < n; i++) expect(now.cake.records[i].event_at).toEqual(m.best[i] ?? 0n);
    const l = cakeLive(w, at.cake);
    expect([l.made, l.stale, l.exponentChanged]).toEqual([m.masks().made, m.masks().stale, m.masks().changed]);
    expect(booksEqualVault(w, at)).toBe(true);
    expect(now.cake.state !== 0).toBe(resolved);
    if (!resolved) {
      // `cake_resolve` waits exactly when the model says it waits; when it does not, it is taken now now and then.
      if (m.verdict(clock).kind === "wait")
        expectError(await send(w, [cakeResolveIx(at.cake, at.pot)]), "NotResolvableYet");
      else if (next() < 0.3 && op < OPS - 4) {
        expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
        resolved = true;
      }
    }
  }
  const ended = await finish(run, clock, resolved);
  if (!ended.void && m.lacked) await stageTwo(run);
  return {
    lacked: Boolean(m.lacked) && !ended.void,
    voided: ended.void,
    moved: m.moved,
    taken: m.best.filter((x) => x !== undefined).length,
    joined: entered.size,
    liveness: m.live.filter((x) => x.made).length,
    base: m.base.filter(Boolean).length,
  };
}

describe("race walk", () => {
  test(`${SEEDS} seeds of ${OPS} operations of every kind: the Cake is the model's after every one, I24 and I25 hold, the result is the specification's`, async () => {
    const total = { lacked: 0, voided: 0, moved: 0, taken: 0, joined: 0, liveness: 0, base: 0 };
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = await walk(seed);
      total.lacked += Number(r.lacked);
      total.voided += Number(r.voided);
      total.moved += r.moved;
      total.taken += r.taken;
      total.joined += r.joined;
      total.liveness += r.liveness;
      total.base += r.base;
    }
    // The walk reaches what it claims: touches are taken, the book is lowered, liveness and baselines are recorded, races are void by the
    // failures, joins are taken between records, and stage-2 cases turn up and are executed.
    expect(total.taken).toBeGreaterThanOrEqual(SEEDS / 3);
    expect(total.moved).toBeGreaterThan(0);
    expect(total.liveness).toBeGreaterThan(0);
    expect(total.voided).toBeGreaterThan(0);
    expect(total.joined).toBeGreaterThan(0);
    expect(total.base).toBeGreaterThan(0);
    expect(total.lacked).toBeGreaterThan(0);
    console.log(`race walk: ${SEEDS} seeds, ${SEEDS * OPS} operations, ${JSON.stringify(total)}`);
  }, 900_000);
});
