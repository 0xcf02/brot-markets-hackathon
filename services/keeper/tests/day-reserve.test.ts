/**
 * Purpose: the day's reserves and the share table, pure (Sprint 54, lane qs, the day's stage 1; design v2 R3 and R5). `resD` is what the view shows is
 *          due plus a decaying reserve (never under `DUTY_MIN`); `resP` is what the campaigns about to be paid cost; the share table is the one the
 *          design walks: n pots, each with endless work, take the room in equal shares, each ending within one transaction (`TX_MAX`, 67 at a batch
 *          of 10) of its share, the room that is left idle at most `TX_MAX` a pot. Every constant is read from `DAY_PROPS`; the sums are written out
 *          here separately from the code under test.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";

import { DAY_PROPS as P, txMax } from "../src/day-props";
import { emptyView, resD, resP, seenOf, shareAdmits, shareMin } from "../src/day-reserve";

const B = 10;

describe("`seen` and `resD`, from a view", () => {
  test("an empty view shows nothing: resD is the decaying reserve alone, never under DUTY_MIN", () => {
    expect(seenOf(emptyView(), B)).toBe(0);
    expect(resD(emptyView(), B, 86_400)).toBe(P.DUTY_CALLS); // the first second of the day
    expect(resD(emptyView(), B, 0)).toBe(P.DUTY_MIN); // the last millisecond: the floor of the reserve
    expect(resD(emptyView(), B, 86_400 / 2)).toBe(P.DUTY_CALLS / 2);
  });
  test("each thing the view shows is reserved at its own figure", () => {
    const v = {
      ...emptyView(),
      ...{ openDueToday: 3, poolTracksLeft: 4, clockArmed: 2, crossingsArmed: 1, recordSteps: 5 },
      ...{ potsFinalizable: 2, potsLastCount: 1 },
    };
    const last = P.CALLS_LISTING + P.EST_TX * Math.ceil(P.LAST_PAGES / B);
    expect(seenOf(v, B)).toBe(
      3 * P.CALLS_OPEN_DUE + 4 * P.CALLS_POOL_TRACK + 2 * P.CALLS_CLOCK_DUTY + P.CALLS_CROSSING + 5 * P.EST_TX + 2 * P.EST_TX + last,
    );
  });
  test("a campaign with joins to tally: 2 + EST_TX transactions of its pages (its entries when no listing has shown the pages)", () => {
    const one = (pages: number | null) => seenOf({ ...emptyView(), untallied: [{ entries: 95, pages }] }, B);
    expect(one(25)).toBe(P.CALLS_LISTING + P.EST_TX * 3); // 25 pages, 10 to a transaction
    expect(one(null)).toBe(P.CALLS_LISTING + P.EST_TX * 10); // 95 entries
    expect(seenOf({ ...emptyView(), untallied: [{ entries: 1, pages: 1 }, { entries: 1, pages: 1 }] }, B)).toBe(2 * (P.CALLS_LISTING + P.EST_TX));
  });
  test("the grant: what is left of the pool, or what the pots' transactions would cost, the less", () => {
    const grant = (used: number, txLeft: number) => seenOf({ ...emptyView(), grant: { used, txLeft } }, B);
    expect(grant(0, 1_000)).toBe(P.GRANT_CALLS);
    expect(grant(100, 1_000)).toBe(P.GRANT_CALLS - 100);
    expect(grant(0, 3)).toBe(3 * P.EST_TX);
    expect(grant(P.GRANT_CALLS + 50, 9)).toBe(0); // never negative
  });
});

describe("`resP`: the payouts of the campaigns finalized or ending before midnight", () => {
  test("none: 0; each: 2 x rounds + EST_TX x its transactions", () => {
    expect(resP(emptyView(), B)).toBe(0);
    const v = { ...emptyView(), paying: [{ entriesOpen: 0 }, { entriesOpen: 96 }] };
    const each = (open: number) => 2 * P.PAY_ROUNDS + P.EST_TX * Math.ceil((open + P.PAY_EXTRA_ITEMS) / B);
    expect(resP(v, B)).toBe(each(0) + each(96));
  });
});

describe("`TX_MAX` and the share table (R5)", () => {
  test("TX_MAX is batchMax + 57: 67 at 10, 69 at 12", () => {
    expect([txMax(10), txMax(12)]).toEqual([67, 69]);
    expect(shareMin(B)).toBe(670);
  });

  /** n pots with endless work take transactions in turn while admitted; each admission is recomputed. Returns what each took. */
  function takeAll(n: number, room0: number, batchMax = B) {
    const q = Array.from({ length: n }, () => 0);
    const tx = txMax(batchMax);
    let room = room0;
    for (let moved = true; moved; ) {
      moved = false;
      for (let i = 0; i < n; i++) {
        const sumQ = q.reduce((a, b) => a + b, 0);
        if (room < tx || !shareAdmits({ q: q[i]!, sumQ, n, room, batchMax })) continue;
        q[i]! += tx;
        room -= tx;
        moved = true;
      }
    }
    return { q, room };
  }

  // The design's table (13,600 and 9,300 less the walked floor): n waiting pots, each with endless work.
  for (const [n, room, share] of [[2, 10_480, 5_240], [3, 10_480, 3_493], [5, 10_480, 2_096], [12, 10_480, 873], [2, 6_180, 3_090], [3, 6_180, 2_060], [5, 6_180, 1_236]] as const)
    test(`${n} waiting pots, room ${room}: each ends within one transaction of ${share}, the idle room at most one transaction a pot`, () => {
      const { q, room: left } = takeAll(n, room);
      for (const taken of q) expect([taken <= Math.floor(room / n), taken > Math.floor(room / n) - 74]).toEqual([true, true]);
      expect(Math.abs(Math.floor(room / n) - share)).toBeLessThan(2); // the table's own figure
      expect(left).toBeLessThanOrEqual(74 * n);
      expect(Math.max(...q) - Math.min(...q)).toBeLessThanOrEqual(txMax(B)); // equal shares
    });

  test("SHARE_MIN binds: twelve pots in a room of 6,180 (515 each), served oldest first: nine take 670, the tenth 134, the last two nothing", () => {
    // Each admission is `q + 67 <= max(670, 515)`: ten transactions (670) a pot while the room lasts. That is nine pots (6,030), two more transactions (134) for
    // the tenth and nothing for the eleventh and the twelfth. (The design's table says "about 606 for ten, about 54 for the eleventh, 0 for one": its
    // figures are approximate; these are the transactions' own count.)
    const q = Array.from({ length: 12 }, () => 0);
    let room = 6_180;
    for (let i = 0; i < 12; i++)
      while (room >= txMax(B) && shareAdmits({ q: q[i]!, sumQ: q.reduce((a, b) => a + b, 0), n: 12, room, batchMax: B })) [q[i]!, room] = [q[i]! + txMax(B), room - txMax(B)];
    expect(q).toEqual([...Array.from({ length: 9 }, () => 670), 134, 0, 0]);
    expect(room).toBe(6_180 - 9 * 670 - 134);
  });
  test("a lone pot has the whole room; a pot under its share is never refused for share", () => {
    expect(shareAdmits({ q: 9_000, sumQ: 9_000, n: 1, room: 1_480, batchMax: B })).toBe(true); // 9,000 + 67 <= 10,480
    expect(shareAdmits({ q: 100, sumQ: 5_000, n: 4, room: 100, batchMax: B })).toBe(true); // 167 <= max(670, 1,275)
    expect(shareAdmits({ q: 10_480, sumQ: 10_480, n: 1, room: 0, batchMax: B })).toBe(false);
  });
});
