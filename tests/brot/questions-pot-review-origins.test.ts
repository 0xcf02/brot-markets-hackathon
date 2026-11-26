/**
 * Purpose: the security red team's second file for Sprint 50 lane qp: a house pot, a credit pot and a voucher join
 *          taken through the tally, the snapshot, every payment and the close by the program itself (the lane's own
 *          settlement tests open paid pots and join from wallets only), with I25 after every instruction and every
 *          lamport at a named payee at the end. Run from the worktree root through heavy.sh.
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeResolveIx, later } from "./questions-cake-flow";
import {
  joinPot,
  potConfirmIx,
  potVoucherJoinIx,
  recordAll,
} from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import {
  gone,
  potCloseIx,
  settleAll,
  shareIx,
  stepBooks,
  total,
} from "./questions-pot-settle-kit";
import {
  balance,
  expectError,
  expectOk,
  fundedWallet,
  send,
  setTime,
} from "./setup";
import { load } from "./vouchers";

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const measures = (win: number) => FROM.map((v, i) => (i === win ? (v * 110n) / 100n : (v * 98n) / 100n));
const SOL = 10n ** 9n;

type Path = "paid" | "credit" | "house";

async function cycle(path: Path, o: { win: number; voucherOn?: number; backstop?: boolean }) {
  const w = await potWorld();
  const opener = path === "paid" ? w.creator : path === "credit" ? w.kol : w.opener;
  const bakers = [await fundedWallet(w, 100n), await fundedWallet(w, 100n), await fundedWallet(w, 100n)];
  const wallets = [opener.address, w.voucherAuthority.address, w.baker.address, ...bakers.map((b) => b.address)];
  const before = await total(w, wallets, [], false);
  const at = await openPot(w, ask(w, {}), path);
  expectOk(at.sent);
  const accounts = [at.pot, at.vault, at.cake, at.question];
  expectOk((await recordAll(w, at, 0, FROM)).sent);
  expectOk(await joinPot(w, bakers[0]!, at, 0, 2n * SOL));
  expectOk(await joinPot(w, bakers[1]!, at, 1, 3n * SOL));
  expectOk(await joinPot(w, bakers[2]!, at, 2, 4n * SOL));
  const keys = bakers.map((b) => b.address);
  if (o.voucherOn !== undefined) {
    expectOk(await load(w, w.voucherAuthority, w.baker.address, 2n * SOL));
    const join = await potVoucherJoinIx(w, w.baker, at, o.voucherOn, w.voucherAuthority.address);
    expectOk(await send(w, [join]));
    keys.push(w.baker.address);
  }
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  expectOk((await recordAll(w, at, 1, measures(o.win))).sent);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  if (o.backstop) later(w, 30n * 86_400n + 1n);
  const feeVault = await P.feeVaultPda();
  const feeBefore = balance(w, feeVault);
  const log = await settleAll(w, at, keys, {
    payer: opener.address,
    stopBeforeClose: true,
    tally: o.backstop ? "after" : "before",
  });
  const pot = readPot(w, at.pot);
  await stepBooks(w, at, "pot_close", await potCloseIx(w, at, opener.address), log);
  for (const account of accounts) expect(gone(w, account)).toBe(true);
  const after = await total(w, wallets, accounts, false);
  return { w, at, pot, log, before, after, opener, feeGained: balance(w, feeVault) - feeBefore };
}

const settled = (r: Awaited<ReturnType<typeof cycle>>, baker: string) =>
  r.log
    .filter((l) => l.label === "pot_settle_entry")
    .map((l) => l.sent.events.find((e) => e.name === "PotEntrySettled")!)
    .find((e) => e.data.baker === baker)!.data;

describe("red team: origins and vouchers through the binary", () => {
  test("a house pot splits: its share is Brot's, with the fee; the opener is paid none", async () => {
    const r = await cycle("house", { win: 1 });
    const s = r.pot.snapshot;
    console.log("house:", { mode: r.pot.settle_mode, fee: s.fee, share: s.share, from_fee: r.pot.share_from_fee });
    expect([r.pot.settle_mode, r.pot.origin]).toEqual([0, P.Origin.House]);
    expect((s.share as bigint) > 0n).toBe(true);
    expect(r.pot.creator_share_settled).toBe(1);
    const fee = r.log.find((l) => l.label === "pot_collect_fee")!.sent.events[0]!.data;
    expect(fee.house_share).toBe(s.share);
    expect(fee.fee).toBe((s.fee as bigint) - (r.pot.share_from_fee as bigint) + (s.share as bigint));
    expect(r.after).toEqual(r.before);
  });

  test("a house pot's opener is refused the share", async () => {
    const w = await potWorld();
    const bakers = [await fundedWallet(w, 100n), await fundedWallet(w, 100n)];
    const at = await openPot(w, ask(w, {}), "house");
    expectOk(at.sent);
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    expectOk(await joinPot(w, bakers[0]!, at, 0, 2n * SOL));
    expectOk(await joinPot(w, bakers[1]!, at, 1, 3n * SOL));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, measures(1))).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const log = await settleAll(
      w,
      at,
      bakers.map((b) => b.address),
      { payer: w.opener.address, stopBeforeClose: true },
    );
    expect(log.some((l) => l.label === "pot_settle_creator_share")).toBe(false);
    expectError(await send(w, [await shareIx(w, at, w.opener.address)]), "CreatorShareNotDue");
  });

  test("a credit pot splits: the share to its opener, every lamport at a payee", async () => {
    const r = await cycle("credit", { win: 1 });
    console.log("credit:", { mode: r.pot.settle_mode, opening_fee: r.pot.opening_fee, prize: r.pot.prize_lamports });
    expect([r.pot.settle_mode, r.pot.origin]).toEqual([0, P.Origin.Credit]);
    expect(r.log.some((l) => l.label === "pot_settle_creator_share")).toBe(true);
    expect(r.after).toEqual(r.before);
  });

  test("a voucher on the winning answer is paid as any winner", async () => {
    const r = await cycle("paid", { win: 2, voucherOn: 2 });
    const paid = settled(r, r.w.baker.address);
    console.log("voucher win:", paid);
    expect(r.pot.settle_mode).toBe(0);
    expect((paid.paid as bigint) > 0n && paid.voucher_to_fee === 0n).toBe(true);
    expect(r.after).toEqual(r.before);
  });

  test("a voucher on a losing answer returns nothing", async () => {
    const r = await cycle("paid", { win: 1, voucherOn: 2 });
    const paid = settled(r, r.w.baker.address);
    expect([paid.paid, paid.voucher_to_fee]).toEqual([0n, 0n]);
    expect(r.after).toEqual(r.before);
  });

  test("a refunded voucher's principal goes to the fee vault, never to the baker (the backstop)", async () => {
    const r = await cycle("paid", { win: 1, voucherOn: 2, backstop: true });
    const paid = settled(r, r.w.baker.address);
    expect([r.pot.settle_mode, r.pot.backstop]).toEqual([3, 1]);
    expect([paid.paid, paid.voucher_to_fee]).toEqual([0n, 2n * SOL]);
    expect(r.pot.voucher_to_fee).toBe(2n * SOL);
    expect(r.after).toEqual(r.before);
  });
});
