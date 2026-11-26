/**
 * Purpose: the race's walk (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.8 and 15, I24 and I25; Sprint 51, rewritten in the fix
 *          round): a seeded, bounded and reproducible walk over orders of `cake_record` of a race on BTC, SOL and ETH, absolute
 *          or percent, one subject downward, by any wallet (the record carries no signer): every kind (`what` 0 to 4, a mask
 *          of two), touches that are short of their target, stale, in another exponent or outside the question, in any minute
 *          and at any later time, past the deadline and the book's close. After every operation the book is what the model
 *          (`questions-race-walk-kit.ts`, from the specification's rule) says: `book_closes_at` moved at most once, only down, only
 *          by the first touch (I24); `info_at` is the earliest minute taken; the program took exactly what the model took; the
 *          pot's books equal its vault (I25). At the book's close the winner is the earliest touch taken, the question is never
 *          void, and unless an earlier provable touch came after the close it is the earliest provable one; in that case the
 *          stage-2 outcome is executed (a contest, stage 1's page finding the touch, the admin's void, every wallet back).
 *          Needs the SBF build. Filter: `bun test tests/ -t "race walk"`. `BROT_WALK_SEEDS` sets the seeds (default 40).
 * Version: 0.2.0 (fix round)
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { booksEqualVault, joinPot, potContestIx, potDecideIx, potRereadIx } from "./questions-pot-flow";
import { ask, FIXTURE, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { book, clockAt, installLive, LIVE, raceAsk, recordPrices } from "./questions-new-kit";
import { settleAll } from "./questions-pot-settle-kit";
import { as, ABS, DOWN, FEEDS, Model, priceFor, rng } from "./questions-race-walk-kit";
import { balance, expectOk, fundedWallet, send } from "./setup";

const SEEDS = Number(process.env.BROT_WALK_SEEDS ?? 40);
const OPS = 24;

async function walk(seed: number) {
  const next = rng(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const percent = seed % 2 === 0;
  const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.Race) });
  const live = await installLive(w, FEEDS);
  const targets = FEEDS.map((f) => (percent ? 1_000n : ABS[f]));
  const a = raceAsk(ask(w).deadlineAt, { feeds: FEEDS, targets, percent, down: DOWN });
  const at = await openPot(w, a, "paid", percent ? {} : { extra: live });
  expectOk(at.sent);
  const pot = readPot(w, at.pot);
  const opens = minuteOf(pot.opens_at as bigint);
  const deadline = pot.deadline_at as bigint;
  // A percent race refuses every join until each baseline is recorded; an absolute one needs none.
  if (percent)
    expectOk(
      await recordPrices(
        w,
        at,
        0,
        FEEDS.map((f) => LIVE[f]),
        FEEDS,
      ),
    );
  const baker = await fundedWallet(w, 100n);
  const senders = [w.client.payer, await fundedWallet(w, 10n), await fundedWallet(w, 10n), await fundedWallet(w, 10n)];
  const start = balance(w, baker.address);
  expectOk(await joinPot(w, baker, at, pick(4), P.SOL, { live }));
  const m = new Model(deadline, BigInt(readCake(w, at.cake).book_hold_secs));
  let clock = opens + 100n;
  for (let op = 0; op < OPS; op++) {
    const s = pick(3);
    const r = next();
    const what = r < 0.6 ? 3 : r < 0.68 ? 0 : r < 0.76 ? 1 : r < 0.84 ? 2 : r < 0.92 ? 4 : 3;
    const region = next();
    const minute =
      region < 0.7
        ? opens + 60n * BigInt(1 + pick(40))
        : region < 0.82
          ? deadline - 60n * BigInt(pick(5))
          : region < 0.92
            ? deadline + 60n * BigInt(1 + pick(5))
            : opens - 60n * BigInt(1 + pick(3));
    // Mostly minutes pass; now and then the book's hold (12 hours) does, or the whole day and the hour past the deadline.
    clock = (clock > minute + 70n ? clock : minute + 70n) + BigInt(pick(2) * 300);
    if (next() < 0.1) clock += 50_000n;
    if (next() < 0.06 && clock < deadline + 3_700n) clock = deadline + 3_700n;
    clockAt(w, clock);
    const hit = next() < 0.7;
    const stale = next() < 0.2;
    const odd = next() < 0.1;
    const two = what === 3 && next() < 0.08;
    const mask = two ? (1 << s) | (1 << ((s + 1) % 3)) : 1 << s;
    const feed = FEEDS[s]!;
    const price = priceFor(percent, s, hit);
    const proveAt = what === 0 ? opens : what === 1 ? deadline : minute;
    const proofs =
      what === 2 || what === 4
        ? []
        : await proofsAt(w, proveAt, [[FIXTURE[feed], price]], stale ? 61n : 2n, odd ? -9 : undefined);
    const ix = cakeRecordIx(at.cake, at.pot, what, mask, proofs, what === 3 ? minute : 0n);
    const sent = await send(as(w, senders[pick(4)]!), [ix]);
    const valid = what === 3 && !two && hit && !stale && !odd && minute >= opens && minute <= deadline;
    const takes = m.offer(s, minute, clock, valid);
    expect([op, what, sent.ok]).toEqual([op, what, takes]);
    const now = book(w, at);
    // I24: the close moved at most once, only down, only by the first touch; `info_at` is the earliest minute taken.
    expect([now.closes, now.info, m.moved <= 1]).toEqual([m.closes, m.info, true]);
    for (let i = 0; i < 3; i++)
      if (!percent || m.best[i] !== undefined) expect(now.cake.records[i].event_at).toEqual(m.best[i] ?? 0n);
    expect(booksEqualVault(w, at)).toBe(true);
  }
  // The result at the book's close: the earliest taken, never void, never a later touch.
  clockAt(w, clock > m.closes ? clock : m.closes);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  const cake = readCake(w, at.cake);
  const want = m.verdict(deadline);
  expect([cake.state, cake.winners, cake.event_at]).toEqual([1, want.winners, want.eventAt]);
  if (!m.lacked) {
    expect(want.winners === 0b1000 ? undefined : want.eventAt).toBe(m.earliestProvable);
    return { lacked: false, moved: m.moved, taken: m.best.filter((x) => x !== undefined).length };
  }
  // The stage-2 case: an earlier provable touch arrived after the book closed. Stage 1 finds it, stage 2 voids the question
  // as the house's failure, and every wallet gets back what it put in.
  const { s, minute } = m.lacked;
  expect(minute < (m.best[s] ?? deadline + 1n)).toBe(true);
  expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
  const page: Awaited<ReturnType<typeof proofsAt>> = [];
  for (let i = 0; i < 3; i++) {
    if (percent) page.push(...(await proofsAt(w, opens, [[FIXTURE[FEEDS[i]!], LIVE[FEEDS[i]!]]])));
    if (m.best[i] !== undefined)
      page.push(...(await proofsAt(w, m.best[i]!, [[FIXTURE[FEEDS[i]!], priceFor(percent, i, true)]])));
  }
  page.push(...(await proofsAt(w, minute, [[FIXTURE[FEEDS[s]!], priceFor(percent, s, true)]])));
  expectOk(await send(w, [await potRereadIx(at, page)]));
  expect([readPot(w, at.pot).contest_state, readPot(w, at.pot).stage_one_result]).toEqual([2, 2]);
  expectOk(await send(w, [await potDecideIx(w.admin, at.pot, P.ContestDecision.Void, P.VoidReason.MissedWindow)]));
  await settleAll(w, at, [baker.address], { payer: readPot(w, at.pot).payer });
  expect(balance(w, baker.address)).toBe(start);
  return { lacked: true, moved: m.moved, taken: m.best.filter((x) => x !== undefined).length };
}

describe("race walk", () => {
  test(`${SEEDS} seeds of ${OPS} records of every kind: the book is the model's after every one, I24 and I25 hold, the winner is the earliest taken`, async () => {
    let lacked = 0;
    let moved = 0;
    let taken = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = await walk(seed);
      lacked += Number(r.lacked);
      moved += r.moved;
      taken += r.taken;
    }
    // The walk reaches what it claims: touches are taken, the book is lowered, and stage-2 cases turn up and are executed.
    expect(taken).toBeGreaterThanOrEqual(SEEDS / 2);
    expect(moved).toBeGreaterThan(0);
    expect(lacked).toBeGreaterThan(0);
    console.log(
      `race walk: ${SEEDS} seeds, ${SEEDS * OPS} records, ${taken} touches taken, the book lowered ${moved} times, ${lacked} stage-2 cases executed`,
    );
  }, 120_000);
});
