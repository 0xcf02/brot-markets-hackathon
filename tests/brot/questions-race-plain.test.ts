/**
 * Purpose: the fix round's C1 (Sprint 51; both reviewers' critical finding), the reviewers' proofs turned round: a plain price
 *          record (`cake_record` `what` 0 or 1) is refused on a race, except a percent race's baseline, so no record that is
 *          not a touch can make a subject "touch" at minute 0; the true result stands ("none", or the true touch).
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { describe, expect, test } from "bun:test";

import { cakeRecordIx, proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { joinPot, potVoucherJoinIx } from "./questions-pot-flow";
import { load } from "./vouchers";
import * as P from "./program";
import { E8, FIXTURE } from "./questions-pot-kit";
import { book, clockAt, LIVE, openRace, resolveAtClose, touch } from "./questions-new-kit";
import { expectError, expectOk, fundedWallet, send } from "./setup";

describe("race plain records", () => {
  test("an absolute race refuses a baseline and a measure; none wins when nothing touched; the true touch wins when one did", async () => {
    for (const touched of [false, true]) {
      const r = await openRace();
      const { w, at, opens, deadline } = r;
      const baker = await fundedWallet(w, 100n);
      expectOk(await joinPot(w, baker, at, 1, P.SOL, { live: r.live }));
      const [base] = await proofsAt(w, opens, [[FIXTURE.SOL, LIVE.SOL]]);
      expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 0, 0b10, [base!])]), "BadInstructionData");
      clockAt(w, deadline + 5n);
      const [measure] = await proofsAt(w, deadline, [[FIXTURE.SOL, LIVE.SOL]]);
      expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b10, [measure!])]), "BadInstructionData");
      expect(book(w, at).cake.recorded).toBe(0);
      if (touched) {
        clockAt(w, opens + 700n);
        expectOk(await touch(w, at, 1, "SOL", opens + 600n, 141n * E8));
      }
      expectOk(await resolveAtClose(w, at));
      const cake = readCake(w, at.cake);
      expect([cake.winners, cake.event_at]).toEqual(touched ? [0b010, opens + 600n] : [0b100, deadline]);
    }
  });

  test("a percent race takes its baseline and refuses a measure, which would be read as a touch at minute 0", async () => {
    const r = await openRace({ percent: true });
    const { w, at, opens, deadline } = r;
    const [base] = await proofsAt(w, opens, [
      [FIXTURE.BTC, LIVE.BTC],
      [FIXTURE.SOL, LIVE.SOL],
    ]).then((p) => p);
    expect(base).toBeDefined();
    const [m] = await proofsAt(w, deadline, [[FIXTURE.BTC, LIVE.BTC]]);
    clockAt(w, deadline + 5n);
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b01, [m!])]), "BadInstructionData");
    clockAt(w, opens + 10n);
    const ok = await proofsAt(w, opens, [
      [FIXTURE.BTC, LIVE.BTC],
      [FIXTURE.SOL, LIVE.SOL],
    ]);
    expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 0, 0b11, ok)]));
    clockAt(w, deadline + 10n);
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b11, ok)]), "BadInstructionData");
    expectOk(await resolveAtClose(w, at));
    const cake = readCake(w, at.cake);
    expect([cake.winners, cake.event_at]).toEqual([0b100, deadline]);
  });
});

describe("race voucher join (red team M1)", () => {
  test("a voucher spends on a race of two subjects: the race's accounts come before the tail the voucher's close reads (SOL)", async () => {
    const r = await openRace();
    const { w, at } = r;
    const voucher = await fundedWallet(w, 1_000n);
    expectOk(await load(w, w.voucherAuthority, voucher.address, P.SOL));
    expectOk(await send(w, [await potVoucherJoinIx(w, voucher, at, 1, w.voucherAuthority.address, { live: r.live })]));
  });
});
