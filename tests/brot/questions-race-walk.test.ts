/**
 * Purpose: the race's walk (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.8 and 15, I24 and I25; Sprint 51 fix round, rewritten in Sprint 52,
 *          part B, and again in its fix round): a seeded, bounded and reproducible walk over orders of `cake_record` and of joins on a race of
 *          two, three or four subjects on Pyth prices, absolute or percent (SOL downward), by any of four wallets (a record carries no signer):
 *          every kind (`what` 0 to 5 and an unknown one), a mask of one subject, another, both or none, an `at` that is not zero, touches short
 *          of their target, late, in another exponent or outside the question, minutes before the opening, at it, on the first whole minute,
 *          inside the question, at the deadline and past it, liveness records before, at and inside the window and past it, percent baselines
 *          taken inside the walk. Each seed is one of eight kinds (`questions-race-walk-plan.ts`) so that every ending the specification has
 *          is reached by design: a touch decides, "none" with every feed alive, a stale feed, a feed in another exponent, a liveness nobody
 *          recorded, stage 2 after an earlier touch came past the book's close; the Clock moves in small steps until the last third of the
 *          operations; a join is taken in every seed before the first record. After every operation the Cake is what the model
 *          (`questions-race-walk-kit.ts`, from the specification's rule) says: the program took exactly what the model took, `recorded` and
 *          the three liveness masks equal the model's, `book_closes_at` moved at most once and only down (I24), `info_at` is the earliest
 *          minute taken, the pot's books equal its vault (I25, with money in them), and `cake_resolve` waits exactly when the model says it
 *          waits. The result is the earliest provable touch, or "none" with every feed proven alive, or a void by a failure present; a void
 *          returns every wallet to its start. The walk asserts what it reached (floors, never "above zero"). Needs the SBF build.
 *          Filter: `bun test tests/ -t "race walk"`. `BROT_WALK_SEEDS` sets the seeds (default 48).
 * Version: 0.4.0 (Sprint 52, fix round)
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
import { clockFor, KINDS, phaseOf } from "./questions-race-walk-plan";
import { balance, expectError, expectOk, fundedWallet, send } from "./setup";

const SEEDS = Number(process.env.BROT_WALK_SEEDS ?? 48);
const OPS = 28;

async function walk(seed: number) {
  const next = rng(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const kind = KINDS[seed % KINDS.length]!;
  const feeds = FEED_SETS[seed % 3]!;
  const n = feeds.length;
  const percent = Math.floor(seed / KINDS.length) % 2 === 0;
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
  const baselines = async (named: number[], c: bigint) => {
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
  };
  // What is missing and recordable now (the walk's end): a baseline, then a liveness record, as a wallet would make them.
  const help = async (c: bigint) => {
    if (percent && c <= opens + grace && m.base.some((b) => !b))
      await baselines(
        m.base.map((b, i) => (b ? -1 : i)).filter((i) => i >= 0),
        c,
      );
    const t = c < deadline ? deadline + 10n : c;
    clockAt(w, t);
    for (let i = 0; i < n; i++)
      if (!m.live[i]!.made && t <= deadline + grace) {
        expect(m.offerLive(i, t, { fresh: true, normal: true })).toBe(true);
        expectOk(await record(5, 1 << i, await proofsOf([i], deadline, 2n, false, false)));
      }
  };
  // A percent race takes its baselines inside the walk: most seeds start with all of them, the others take them in the first two operations.
  const early = !percent || next() < 0.75;
  if (percent && early)
    await baselines(
      feeds.map((_, i) => i),
      clock,
    );
  const joinAt = early ? 0 : 2;
  const run: Run = { w, at, m, feeds, percent, opens, deadline, bakers, start, next, help, helps: kind.help };
  const entered = new Set<number>();
  let resolved = false;
  let forcedLive = false;
  let [moneyOps, unresolvedOps] = [0, 0];
  for (let op = 0; op < OPS; op++) {
    const phase = phaseOf(op, OPS);
    const allMade = m.live.every((l) => l.made);
    const limit = kind.help && !allMade ? deadline + grace - 1n : undefined;
    // After the result the Clock stays where it is: the review window runs, and every record is refused.
    if (!resolved && op > 0) {
      const to = clockFor(op, OPS, clock, { opens, deadline, closes: m.closes, grace }, pick, limit);
      if (to > clock) clock = to;
    }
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
    const noise = { stale: next() < 0.1, odd: next() < 0.06, off: next() < 0.04, at: next() < 0.06 };
    const hit = kind.touches && next() < 0.85;
    const inWindow = clock >= deadline && clock <= deadline + grace;
    // The forced liveness record: the bad one of its kind (or none), made once inside the window, before any random one.
    const forceLive = kind.liveness && !forcedLive && inWindow && !resolved && phase === 3;
    // A kind that ends on "none" or on a named failure draws no other failure into its liveness records (a race that a touch decides may).
    const bad = {
      stale: (forceLive && kind.bad === "stale") || (kind.touches && noise.stale),
      odd: (forceLive && kind.bad === "exponent") || (kind.touches && noise.odd),
    };
    const two = next() < 0.15 ? (1 << s) | (1 << ((s + 1 + pick(n - 1)) % n)) : 1 << s;
    const mask = next() < 0.03 ? 0 : two;
    const named = subjectsOf(mask);
    const lv = kind.liveness ? (phase === 3 ? 0.3 : 0.04) : 0;
    let what =
      r < 0.3
        ? 3
        : r < 0.3 + lv
          ? 5
          : r < 0.4 + lv
            ? 0
            : r < 0.45 + lv
              ? 1
              : r < 0.48 + lv
                ? 2
                : r < 0.51 + lv
                  ? 4
                  : r < 0.54 + lv
                    ? next() < 0.5
                      ? 6
                      : 255
                    : -1;
    let forced = false;
    if (op === joinAt) [what, forced] = [-1, true];
    else if (kind.touches && op === joinAt + 1) [what, forced] = [3, true];
    else if (!early && op < 2) [what, forced] = [0, true];
    else if (forceLive) [what, forced] = [5, true];
    let sent;
    let expected: boolean;
    if (what === -1) {
      await installLive(w, feeds);
      const who = forced ? 0 : pick(3);
      sent = await joinPot(w, bakers[who]!, at, pick(n + 1), P.SOL, { live });
      expected = !resolved && m.info === 0n && clock < entriesClose && (!percent || m.base.every(Boolean));
      if (sent.ok) entered.add(who);
    } else if (what === 3) {
      const at3 = forced ? 0 : s;
      const t = forced ? firstMinute + 60n * BigInt(pick(30)) : minute;
      const proofs = await proofsOf(
        forced ? [at3] : named.length ? named : [s],
        t,
        noise.stale && !forced ? 61n : 2n,
        noise.odd && !forced,
        hit || forced,
      );
      sent = await record(3, forced ? 1 << at3 : mask, proofs.slice(0, 1), noise.off && !forced ? t + 7n : t);
      const provable = forced || (named.length === 1 && hit && !noise.stale && !noise.odd && !noise.off);
      expected =
        !resolved && m.offer(forced ? at3 : (named[0] ?? s), t, clock, provable && t >= firstMinute && t <= deadline);
    } else if (what === 5) {
      const proofs = await proofsOf(
        forceLive ? [0] : named.length ? named : [s],
        deadline,
        bad.stale ? 61n : 2n,
        bad.odd,
        false,
      );
      sent = await record(5, forceLive ? 1 : mask, proofs.slice(0, 1), noise.at && !forceLive ? 60n : 0n);
      const single = forceLive || named.length === 1;
      expected =
        !resolved &&
        single &&
        !(noise.at && !forceLive) &&
        m.offerLive(forceLive ? 0 : named[0]!, clock, { fresh: !bad.stale, normal: !bad.odd });
      if (forceLive) forcedLive = true;
    } else if (what === 0) {
      const subset = forced ? feeds.map((_, i) => i).filter((i) => !m.base[i] && (op === 1 || i % 2 === 0)) : named;
      const proofs = await proofsAt(
        w,
        opens,
        subset.map((i) => [FIXTURE[feeds[i]!], LIVE[feeds[i]!]]),
        noise.stale && !forced && kind.bad === "stale" ? 61n : 2n,
      );
      sent = await record(0, subset.reduce((x, i) => x | (1 << i), 0) || mask, proofs);
      const fresh = !(noise.stale && !forced && kind.bad === "stale");
      expected = !resolved && percent && subset.length > 0 && m.offerBase(subset, clock, fresh);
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
    if (entered.size > 0) moneyOps++;
    if (!resolved) unresolvedOps++;
    if (!resolved) {
      // `cake_resolve` waits exactly when the model says it waits; when it does not, it is taken now and then, in the last quarter.
      if (m.verdict(clock).kind === "wait")
        expectError(await send(w, [cakeResolveIx(at.cake, at.pot)]), "NotResolvableYet");
      else if (!kind.late && op >= Math.floor(OPS * 0.75) && op < OPS - 2 && next() < 0.3) {
        expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
        resolved = true;
      }
    }
  }
  // An earlier provable touch after the book's close: refused, and stage 1's search finds it at the end.
  if (kind.late && !resolved) {
    clock = clock > m.closes ? clock : m.closes;
    clockAt(w, clock);
    const s = feeds.findIndex(
      (_, i) => (m.best[i] === undefined || m.best[i]! > firstMinute) && (!percent || m.base[i]),
    );
    if (s >= 0) {
      const proofs = await proofsOf([s], firstMinute, 2n, false, true);
      const sent = await record(3, 1 << s, proofs.slice(0, 1), firstMinute);
      expect([sent.ok, m.offer(s, firstMinute, clock, true)]).toEqual([false, false]);
    }
  }
  const ended = await finish(run, clock, resolved);
  const stage2 = !ended.void && Boolean(m.lacked);
  if (stage2) await stageTwo(run);
  return {
    kind: seed % KINDS.length,
    outcome: ended.outcome,
    stage2,
    moved: m.moved,
    taken: m.best.filter((x) => x !== undefined).length,
    joined: entered.size,
    liveness: m.live.filter((x) => x.made).length,
    base: m.base.filter(Boolean).length,
    moneyOps,
    unresolvedOps,
  };
}

describe("race walk", () => {
  test(`${SEEDS} seeds of ${OPS} operations of every kind: the Cake is the model's after every one, I24 and I25 hold, the result is the specification's, every ending is reached`, async () => {
    const t = {
      none: 0,
      touch: 0,
      StaleFeed: 0,
      ExponentChanged: 0,
      MissedWindow: 0,
      stage2: 0,
      moved: 0,
      taken: 0,
      joined: 0,
      liveness: 0,
      base: 0,
      moneyOps: 0,
      unresolvedOps: 0,
    };
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = await walk(seed);
      t[r.outcome as keyof typeof t] += 1;
      t.stage2 += Number(r.stage2);
      for (const k of ["moved", "taken", "joined", "liveness", "base", "moneyOps", "unresolvedOps"] as const)
        t[k] += r[k];
    }
    const ops = SEEDS * OPS;
    console.log(`race walk: ${SEEDS} seeds, ${ops} operations, ${JSON.stringify(t)}`);
    // What the walk reaches, as floors: by design a seed of the first three kinds ends on a touch, of the next two on "none" with every
    // feed alive, of the last three on a void by a stale feed, another exponent and a liveness nobody made (a third of the seeds are
    // run in stage 2, which an earlier touch past the book's close makes); money is in the books from the first join, and most
    // operations are sent to a Cake that is not yet resolved.
    expect(t.touch).toBeGreaterThanOrEqual(Math.floor(SEEDS / 3));
    expect(t.taken).toBeGreaterThanOrEqual(Math.floor(SEEDS / 2));
    expect(t.none).toBeGreaterThanOrEqual(Math.floor(SEEDS / 6));
    for (const reason of ["StaleFeed", "ExponentChanged", "MissedWindow"] as const)
      expect(t[reason]).toBeGreaterThanOrEqual(Math.floor(SEEDS / 12));
    expect(t.stage2).toBeGreaterThanOrEqual(Math.floor(SEEDS / 3));
    expect(t.joined).toBeGreaterThanOrEqual(SEEDS);
    expect(t.moneyOps).toBeGreaterThanOrEqual(Math.floor(ops * 0.8));
    expect(t.unresolvedOps).toBeGreaterThanOrEqual(Math.floor(ops * 0.8));
    expect(t.moved).toBeGreaterThanOrEqual(Math.floor(SEEDS / 3));
    expect(t.liveness).toBeGreaterThanOrEqual(SEEDS);
    expect(t.base).toBeGreaterThan(0);
  }, 900_000);
});
