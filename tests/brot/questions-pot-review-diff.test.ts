/**
 * Purpose: the differential auditor's proof tests of Sprint 50 lane qp (read-only on the worktree): paths the lane's
 *          tests do not take through the binary: a house pot that splits (the share to Brot), late joins through
 *          pot_tally (the Cake's info_at patched, as Sprint 51 will write it), a voucher refunded by a void, and a
 *          house cancel with a sponsor prize.
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeResolveIx, later } from "./questions-cake-flow";
import { patchCake } from "./questions-cake-read";
import {
  entryOf,
  joinPot,
  potAddPrizeIx,
  potCancelIx,
  potConfirmIx,
  potVoucherJoinIx,
  recordAll,
} from "./questions-pot-flow";
import {
  ask,
  E8,
  openPot,
  potWorld,
  readPot,
  readPotEntry,
} from "./questions-pot-kit";
import {
  entriesOf,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  settleAll,
  settleEntryIx,
  shareIx,
  stepBooks,
  type Run,
} from "./questions-pot-settle-kit";
import {
  balance,
  expectOk,
  fundedWallet,
  now,
  send,
  setTime,
} from "./setup";
import { load } from "./vouchers";

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const measures = (win: number) => FROM.map((v, i) => (i === win ? (v * 110n) / 100n : (v * 98n) / 100n));
const ev = (log: Run[], label: string, name: string) =>
  log.filter((l) => l.label === label).flatMap((l) => l.sent.events.filter((e) => e.name === name).map((e) => e.data));
const show = (label: string, value: unknown) =>
  console.log(label, JSON.stringify(value, (_, v) => (typeof v === "bigint" ? `${v}` : v)));

describe("diff audit proofs", () => {
  test("P1 a house pot that splits: the share leaves with the fee, never to the opener, and the pot closes", async () => {
    const w = await potWorld();
    const b = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
    const at = await openPot(w, ask(w), "house");
    expectOk(at.sent);
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    expectOk(await joinPot(w, b[0]!, at, 0, 4n * P.SOL));
    expectOk(await joinPot(w, b[1]!, at, 1, 2n * P.SOL));
    expectOk(await joinPot(w, b[2]!, at, 2, 4n * P.SOL));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, measures(1))).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const opened = readPot(w, at.pot);
    const creatorBefore = balance(w, opened.creator);
    const log = await settleAll(
      w,
      at,
      b.map((x) => x.address),
      { payer: opened.payer, stopBeforeClose: true },
    );
    const pot = readPot(w, at.pot);
    show("P1", {
      origin: pot.origin,
      mode: pot.settle_mode,
      share: pot.snapshot.share,
      fee: pot.snapshot.fee,
      share_from_fee: pot.share_from_fee,
      share_bps: pot.creator_share_bps,
      settled: pot.creator_share_settled,
      labels: log.map((l) => l.label).join(","),
      fee_event: ev(log, "pot_collect_fee", "PotFeeCollected"),
    });
    expect(pot.settle_mode).toBe(0);
    expect((pot.snapshot.share as bigint) > 0n).toBe(true);
    expect(pot.creator_share_settled).toBe(1);
    expect(log.some((l) => l.label === "pot_settle_creator_share")).toBe(false);
    const fee = ev(log, "pot_collect_fee", "PotFeeCollected")[0]!;
    expect(fee.house_share).toBe(pot.snapshot.share);
    expect(fee.fee).toBe(
      (pot.snapshot.fee as bigint) - (pot.share_from_fee as bigint) + (pot.snapshot.share as bigint),
    );
    const refused = await send(w, [await shareIx(w, at, pot.creator)]);
    expect(refused.ok).toBe(false);
    await stepBooks(w, at, "pot_close", await potCloseIx(w, at, opened.payer), log);
    expect(gone(w, at.pot) && gone(w, at.vault) && gone(w, at.cake) && gone(w, at.question)).toBe(true);
    show("P1 creator change", {
      change: balance(w, opened.creator) - creatorBefore,
      payerIsCreator: opened.payer === opened.creator,
    });
  });

  test("P2 late joins through pot_tally: money, voucher principal and Turbo come back whole and stay out of V and L", async () => {
    const w = await potWorld();
    const [b0, b1, b2, b3] = [
      await fundedWallet(w, 1_000n),
      await fundedWallet(w, 1_000n),
      await fundedWallet(w, 1_000n),
      await fundedWallet(w, 1_000n),
    ];
    const at = await openPot(w, ask(w));
    expectOk(at.sent);
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    expectOk(await joinPot(w, b0, at, 1, 1n * P.SOL));
    expectOk(await joinPot(w, b2, at, 0, 1n * P.SOL));
    later(w, 3_600n);
    const lateAt = now(w.client);
    expectOk(await joinPot(w, b1, at, 1, 2n * P.SOL, { turbo: P.SOL }));
    expectOk(await load(w, w.voucherAuthority, b3.address, P.SOL));
    expectOk(await send(w, [await potVoucherJoinIx(w, b3, at, 1, w.voucherAuthority.address)]));
    const joined = readPot(w, at.pot);
    setTime(w.client, (joined.deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, measures(1))).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    // What Sprint 51 will write: an event at `lateAt`, so b1 and b3 joined at or after it.
    patchCake(w, at.cake, { info_at: lateAt });
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const keys = [b0, b1, b2, b3].map((x) => x.address);
    const log: Run[] = [];
    const entries = await entriesOf(w, at, keys);
    for (const e of entries) {
      const n = Number(readPotEntry(w, e.entry).join_count);
      await stepBooks(w, at, "pot_tally", await potTallyIx(at, e.entry, e.baker, 0, n), log);
    }
    const e1 = readPotEntry(w, (await entryOf(w, at.pot, b1.address, 1)).entry);
    const e3 = readPotEntry(w, (await entryOf(w, at.pot, b3.address, 1)).entry);
    const t = readPot(w, at.pot);
    show("P2 tallied", {
      e1: [e1.amount, e1.late, e1.turbo, e1.late_turbo, e1.weighted, e1.weighted_turbo],
      e3: [e3.amount, e3.late, e3.voucher, e3.late_voucher, e3.weighted],
      late: t.books.late,
      late_voucher: t.books.late_voucher,
      late_turbo: t.books.late_turbo,
      weighted: t.books.weighted,
    });
    expect([e1.late, e1.late_turbo, e1.weighted, e1.weighted_turbo]).toEqual([e1.amount, e1.turbo, 0n, 0n]);
    expect([e3.late, e3.late_voucher, e3.weighted]).toEqual([e3.amount, e3.amount, 0n]);
    await stepBooks(w, at, "pot_finalize", await potFinalizeIx(at), log);
    const f = readPot(w, at.pot);
    show("P2 snapshot", {
      mode: f.settle_mode,
      V: f.snapshot.early_right,
      L: f.snapshot.early_wrong,
      Vw: f.snapshot.weighted_right,
      D: f.snapshot.distributable,
      fee: f.snapshot.fee,
      share: f.snapshot.share,
    });
    expect([f.snapshot.early_right, f.snapshot.early_wrong]).toEqual([P.SOL, P.SOL]);
    for (const e of entries) {
      await stepBooks(w, at, "pot_settle_entry", await settleEntryIx(w, at, e.baker, e.answer), log);
    }
    const settled = ev(log, "pot_settle_entry", "PotEntrySettled");
    show("P2 settled", settled);
    const of = (who: string) => settled.find((s) => s.baker === who)!;
    expect([of(b1.address).paid, of(b1.address).turbo_paid, of(b1.address).voucher_to_fee]).toEqual([
      e1.amount,
      e1.turbo,
      0n,
    ]);
    expect([of(b3.address).paid, of(b3.address).voucher_to_fee]).toEqual([0n, e3.amount]);
    expect(of(b0.address).paid).toBe(f.snapshot.distributable);
    expect(of(b2.address).paid).toBe(0n);
    const rest = await settleAll(w, at, [], { payer: f.payer, cancelled: true });
    show("P2 close", ev(rest, "pot_close", "PotClosed"));
    expect(gone(w, at.pot) && gone(w, at.vault)).toBe(true);
  });

  test("P3 a voucher join refunded by a void: its principal to the fee vault, none to the baker", async () => {
    const w = await potWorld();
    const [b0, b1] = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
    const at = await openPot(w, ask(w));
    expectOk(at.sent);
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    expectOk(await load(w, w.voucherAuthority, b0.address, P.SOL));
    expectOk(await send(w, [await potVoucherJoinIx(w, b0, at, 0, w.voucherAuthority.address)]));
    expectOk(await joinPot(w, b1, at, 1, P.SOL));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, measures(1), 61n)).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const before = balance(w, b0.address);
    const log = await settleAll(w, at, [b0.address, b1.address], { payer: w.creator.address, tally: "after" });
    const settled = ev(log, "pot_settle_entry", "PotEntrySettled");
    show("P3", { settled, b0Change: balance(w, b0.address) - before });
    const mine = settled.find((s) => s.baker === b0.address)!;
    expect([mine.paid, mine.voucher_to_fee]).toEqual([0n, P.SOL]);
    // Item 6: a voucher's principal is not the baker's own money, so a refund of it nets zero.
    expect(mine.net).toBe(0n);
    expect(gone(w, at.pot)).toBe(true);
  });

  test("P4 a house cancel returns Brot's part of a sponsor prize; a creator's cancel keeps it", async () => {
    for (const path of ["house", "paid"] as const) {
      const w = await potWorld();
      const sponsor = await fundedWallet(w, 1_000n);
      const at = await openPot(w, ask(w), path);
      expectOk(at.sent);
      const before = balance(w, sponsor.address);
      expectOk(await send(w, [await potAddPrizeIx(w, sponsor, at, 500n)]));
      const opened = readPot(w, at.pot);
      const who = path === "house" ? w.opener : w.creator;
      expectOk(await send(w, [await potCancelIx(who, at.pot)]));
      const log = await settleAll(w, at, [], { payer: opened.payer, sponsors: [sponsor.address], cancelled: true });
      const prize = ev(log, "pot_settle_sponsor_prize", "PotPrizeSettled")[0]!;
      const closed = ev(log, "pot_close", "PotClosed")[0]!;
      show(`P4 ${path}`, {
        amount: prize.amount,
        brot_part: prize.brot_part,
        sponsorChange: balance(w, sponsor.address) - before,
        dust: closed.dust,
      });
      expect((prize.brot_part as bigint) > 0n).toBe(path === "house");
      // Item 7: the dust is the books' (none here), never Brot's kept prize part.
      expect(closed.dust).toBe(0n);
      expect(gone(w, at.pot)).toBe(true);
    }
  });
});
