/**
 * Purpose: a race's late joins and its review (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.8 and 7.8; Sprint 51), through the
 *          binary in LiteSVM: a join made in the touch's minute and the minute before it, less `CLOCK_MARGIN`, comes back
 *          whole (the edge pinned from both sides), and a touch the book lacked, proven at stage 1 at or before the
 *          decisive minute, sends the question to stage 2, which voids it as the house's failure rather than pay "none" or a
 *          later subject over a proven touch. A search that qualifies for nothing reverts with the touch's own error. Needs
 *          the SBF build. Filter: `bun test tests/ -t "race review"`.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { joinPot, potConfirmIx, potContestIx, potDecideIx, potRereadIx } from "./questions-pot-flow";
import { E8, FIXTURE, readPot } from "./questions-pot-kit";
import { clockAt, installLive, openRace, resolveAtClose, touch } from "./questions-new-kit";
import { settleAll } from "./questions-pot-settle-kit";
import { balance, expectError, expectOk, fundedWallet, send } from "./setup";

const BTC_HIT = 100_001n * E8;
const SOL_HIT = 141n * E8;

/** A race with one winner's baker and two losers', its SOL touch at `opens + 1,200` resolved, and stage 1 opened by the team. */
async function contested(o: { exact?: boolean } = {}) {
  const r = await openRace();
  const { w, at, opens } = r;
  const bakers = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
  const start = bakers.map((b) => balance(w, b.address));
  expectOk(await joinPot(w, bakers[0]!, at, 1, 2n * P.SOL, { live: r.live }));
  expectOk(await joinPot(w, bakers[1]!, at, 0, P.SOL, { live: r.live }));
  const t = opens + 1_200n;
  clockAt(w, t + 30n);
  expectOk(await touch(w, at, 1, "SOL", t, SOL_HIT));
  expectOk(await resolveAtClose(w, at));
  expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
  const [book] = await proofsAt(w, t, [[FIXTURE.SOL, SOL_HIT]]);
  return { ...r, bakers, start, t, book: book!, earlier: o.exact ? t : t - 600n };
}
const search = async (
  c: Awaited<ReturnType<typeof contested>>,
  minute: bigint,
  price: bigint,
  gap = 2n,
  exponent?: number,
) => (await proofsAt(c.w, minute, [[FIXTURE.BTC, price]], gap, exponent))[0]!;
const page = async (c: Awaited<ReturnType<typeof contested>>, proofs: Awaited<ReturnType<typeof search>>[]) =>
  send(c.w, [await potRereadIx(c.at, proofs)]);

describe("race review", () => {
  test("a join in the touch's minute and the minute before it, less the margin, comes back whole: both sides of the edge", async () => {
    const r = await openRace();
    const { w, at, opens } = r;
    const [a, b, c, d] = [
      await fundedWallet(w, 1_000n),
      await fundedWallet(w, 1_000n),
      await fundedWallet(w, 1_000n),
      await fundedWallet(w, 1_000n),
    ];
    const t = opens + 1_200n;
    // The touch's minute and the one before it are 120 s, and CLOCK_MARGIN 60 s more: late from t - 180.
    for (const [who, answer, at0] of [
      [a, 0, opens + 5n],
      [b, 0, t - 181n],
      [c, 0, t - 180n],
      [d, 1, opens + 10n],
    ] as const) {
      clockAt(w, at0);
      await installLive(w, r.feeds);
      expectOk(await joinPot(w, who, at, answer, 10n * P.SOL, { live: r.live }));
    }
    clockAt(w, t + 30n);
    expectOk(await touch(w, at, 1, "SOL", t, SOL_HIT));
    expectOk(await resolveAtClose(w, at));
    expect(readCake(w, at.cake).info_at).toBe(t);
    const people = [a, b, c, d].map((x) => x.address);
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const log = await settleAll(w, at, people, { payer: readPot(w, at.pot).payer });
    const paid = (who: string) =>
      log
        .filter((l) => l.label === "pot_settle_entry")
        .flatMap((l) => l.sent.events)
        .map((e) => e.data as { baker: string; paid: bigint })
        .find((e) => e.baker === who)?.paid;
    // The two early losers lose their money; the one at the edge and the one after it are paid back whole.
    expect([paid(a.address), paid(b.address), paid(c.address)]).toEqual([0n, 0n, 10n * P.SOL]);
    expect((paid(d.address) as bigint) > 10n * P.SOL).toBe(true);
  });

  test("a touch the book lacked, earlier than the decisive minute or in it, sends the question to stage 2, which voids it as the house's failure", async () => {
    for (const exact of [false, true]) {
      const c = await contested({ exact });
      const sol = c.book;
      const btc = await search(c, c.earlier, BTC_HIT);
      expectOk(await page(c, [sol, btc]));
      const pot = readPot(c.w, c.at.pot);
      expect([pot.contest_state, pot.stage_one_result]).toEqual([2, 2]);
      expectOk(
        await send(c.w, [await potDecideIx(c.w.admin, c.at.pot, P.ContestDecision.Void, P.VoidReason.MissedWindow)]),
      );
      // Everything goes back: the pot is a Refund, and every unit is at a named payee at the close.
      const people = c.bakers.map((b) => b.address);
      await settleAll(c.w, c.at, people, { payer: readPot(c.w, c.at.pot).payer });
      expect(people.map((who) => balance(c.w, who))).toEqual(c.start);
    }
  });

  test("a page that proves the book and finds nothing earlier agrees, and a search that qualifies for nothing reverts with its own error", async () => {
    const c = await contested();
    const sol = c.book;
    // Short of its target, a minute after the decisive one, a minute outside the question. (A search proof names the minute
    // it was published in, so it is never stale: a proof published late names the next minute.)
    expectError(await page(c, [sol, await search(c, c.earlier, 99_999n * E8)]), "TouchNotReached");
    expectError(await page(c, [sol, await search(c, c.earlier, BTC_HIT, 2n, -9)]), "PriceExponentChanged");
    expectError(await page(c, [sol, await search(c, c.t + 60n, BTC_HIT)]), "TouchNotEarlier");
    expectError(await page(c, [sol, await search(c, c.opens - 120n, BTC_HIT)]), "RecordOutOfWindow");
    // The book's own subject, not earlier than the book's minute: no new fact.
    const same = (await proofsAt(c.w, c.t, [[FIXTURE.SOL, SOL_HIT]]))[0]!;
    expectError(await page(c, [sol, same]), "TouchNotEarlier");
    // The book alone, after stage 1's 24 hours, ends the question as it stands.
    clockAt(c.w, readPot(c.w, c.at.pot).contest_stage_ends_at as bigint);
    expectOk(await page(c, [sol]));
    expect(readPot(c.w, c.at.pot).stage_one_result).toBe(1);
  });
});
