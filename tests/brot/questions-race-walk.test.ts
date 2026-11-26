/**
 * Purpose: the race's walk (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.8 and 15, I24 and I25; Sprint 51): a seeded, bounded
 *          and reproducible walk over orders of records of a race on BTC, SOL and ETH, by any caller (the record carries no
 *          signer), valid or short of their targets, fresh or stale, in the subject's exponent or not, in any minute and at
 *          any later time. After every operation the book is what an independent model says: `book_closes_at` moved at most
 *          once, only down, only by the first touch (I24); `info_at` is the earliest minute taken; each subject's minute is
 *          the earliest taken for it; the program took exactly the operations the model took; the pot's books equal its
 *          vault (I25). At the book's close the winner is the earliest touch that was provable and offered, or the question
 *          is the stage-2 case alone (an earlier valid proof arrived after the book closed). Needs the SBF build. Filter:
 *          `bun test tests/ -t "race walk"`. `BROT_WALK_SEEDS` sets the seeds (default 30).
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { booksEqualVault, joinPot } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { book, clockAt, installLive, raceAsk, resolveAtClose, type Feed } from "./questions-new-kit";
import { expectOk, fundedWallet, send } from "./setup";

const FEEDS: Feed[] = ["BTC", "SOL", "ETH"];
const TARGETS: Record<Feed, bigint> = { BTC: 100_000n * E8, SOL: 140n * E8, ETH: 2_000n * E8 };
const SEEDS = Number(process.env.BROT_WALK_SEEDS ?? 30);
const OPS = 14;

/** A small reproducible generator (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Model = {
  closes: bigint;
  info: bigint;
  best: (bigint | undefined)[];
  moved: number;
  lacked: boolean;
  offered?: bigint;
};

async function walk(seed: number) {
  const next = rng(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const w = await potWorld({ formats: (1 << 2) | (1 << PotFormat.Race) });
  const live = await installLive(w, FEEDS);
  const at = await openPot(
    w,
    raceAsk(ask(w).deadlineAt, { feeds: FEEDS, targets: FEEDS.map((f) => TARGETS[f]) }),
    "paid",
    { extra: live },
  );
  expectOk(at.sent);
  const pot = readPot(w, at.pot);
  const opens = minuteOf(pot.opens_at as bigint);
  const deadline = pot.deadline_at as bigint;
  const baker = await fundedWallet(w, 100n);
  expectOk(await joinPot(w, baker, at, pick(4), P.SOL, { live }));
  const hold = BigInt(readCake(w, at.cake).book_hold_secs);
  const m: Model = {
    closes: deadline + 3_600n,
    info: 0n,
    best: [undefined, undefined, undefined],
    moved: 0,
    lacked: false,
  };
  let clock = opens + 100n;
  let earliestProvable: bigint | undefined;
  const seen = new Set<string>();
  for (let op = 0; op < OPS; op++) {
    const s = pick(3);
    const minute = opens + 60n * BigInt(1 + pick(40));
    // Mostly minutes pass; now and then the book's hold (12 hours) does, and a later record finds the book closed.
    clock = (clock > minute + 70n ? clock : minute + 70n) + BigInt(pick(2) * 300) + (next() < 0.12 ? 50_000n : 0n);
    clockAt(w, clock);
    const hit = next() < 0.7;
    const stale = next() < 0.2;
    const odd = next() < 0.1;
    const price = hit ? TARGETS[FEEDS[s]!] + E8 : TARGETS[FEEDS[s]!] - E8;
    const [proof] = await proofsAt(w, minute, [[FIXTURE[FEEDS[s]!], price]], stale ? 61n : 2n, odd ? -9 : undefined);
    const sent = await send(w, [cakeRecordIx(at.cake, at.pot, 3, 1 << s, [proof!], minute)]);
    const valid = hit && !stale && !odd;
    const open = clock < m.closes;
    const key = `${s}:${minute}`;
    if (valid && !seen.has(key)) {
      seen.add(key);
      if (earliestProvable === undefined || minute < earliestProvable) earliestProvable = minute;
    }
    const takes =
      valid && open && (m.info === 0n || minute <= m.info) && (m.best[s] === undefined || minute < m.best[s]!);
    expect([op, sent.ok]).toEqual([op, takes]);
    if (takes) {
      if (m.info === 0n) {
        const lowered = clock + hold;
        if (lowered < m.closes) {
          m.closes = lowered;
          m.moved += 1;
        }
      }
      m.info = m.info === 0n || minute < m.info ? minute : m.info;
      m.best[s] = minute;
    } else if (
      valid &&
      !open &&
      (m.best[s] === undefined || minute < m.best[s]!) &&
      (m.info === 0n || minute <= m.info)
    ) {
      m.lacked = true;
    }
    const now = book(w, at);
    // I24: the close moved at most once, only down, only by the first touch; `info_at` is the earliest minute taken.
    expect([now.closes, now.info, m.moved <= 1]).toEqual([m.closes, m.info, true]);
    for (let i = 0; i < 3; i++) expect(now.cake.records[i].event_at).toEqual(m.best[i] ?? 0n);
    expect(booksEqualVault(w, at)).toBe(true);
  }
  // The result at the book's close: the earliest taken, never a later touch; the stage-2 case alone may differ from the earliest provable.
  expectOk(await resolveAtClose(w, at));
  const cake = readCake(w, at.cake);
  const taken = m.best.filter((x): x is bigint => x !== undefined);
  const first = taken.length ? taken.reduce((a, b) => (a < b ? a : b)) : undefined;
  const winners =
    first === undefined ? 0b1000 : m.best.reduce((mask, x, i) => (x === first ? mask | (1 << i) : mask), 0);
  expect(cake.winners).toBe(winners);
  expect(cake.event_at).toBe(first ?? deadline);
  if (!m.lacked) expect(first).toBe(earliestProvable);
  else expect(first === undefined || earliestProvable === undefined || first >= earliestProvable).toBe(true);
  return { lacked: m.lacked, moved: m.moved, taken: taken.length };
}

describe("race walk", () => {
  test(`${SEEDS} seeds of ${OPS} records: the book is the model's after every one, I24 and I25 hold, the winner is the earliest taken`, async () => {
    let lacked = 0;
    let moved = 0;
    let taken = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = await walk(seed);
      lacked += Number(r.lacked);
      moved += r.moved;
      taken += r.taken;
    }
    // The walk reaches what it claims: touches are taken, the book is lowered, and a stage-2 case turns up.
    expect(taken).toBeGreaterThan(SEEDS);
    expect(moved).toBeGreaterThan(0);
    console.log(
      `race walk: ${SEEDS} seeds, ${SEEDS * OPS} records, ${taken} touches taken, the book lowered ${moved} times, ${lacked} stage-2 cases`,
    );
  });
});
