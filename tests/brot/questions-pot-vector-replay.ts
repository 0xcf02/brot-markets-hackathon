/**
 * Purpose: one row of the pot vectors replayed through the binary, in SOL or in USDC (QUESTION-FORMATS-SPEC 1.0.5 section
 *          15): a real pot is opened and its Pot, entries, joins and Cake are written as the row's joins leave them (the
 *          joins untallied, the books holding only what each join booked), its vault funded with exactly what the row booked
 *          in, a third place's prize and the creator's own with a Brot part each. The binary then runs `pot_tally` over every
 *          join (pages of one to three; a void is tallied after its finalize, as a rent-only act), `pot_finalize`, every
 *          settlement and the close, and the row's figures are read from the payees' balances, not from the program's
 *          events: each wallet's payout, the fee vault at the fee's collection, the creator's share, the opening's return,
 *          each prize's return, and the dust of the close.
 * Version: 0.2.0 (the fix round: SOL and USDC, through `pot_tally`, balances, prizes with a Brot part; 0.1.0, Sprint 50)
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { expect } from "bun:test";
import type { ReadonlyUint8Array } from "@solana/kit";
import {
  generateKeyPairSigner,
  getAddressEncoder,
  getProgramDerivedAddress,
  lamports,
  type Address,
} from "@solana/kit";

import { encode } from "./layouts";
import * as P from "./program";
import { patchCake } from "./questions-cake-read";
import { patchAccount } from "./questions-pot-flow";
import { ask, openPot, potWorld, readPot } from "./questions-pot-kit";
import {
  collectFeeIx,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
  shareIx,
  sponsorPrizeIx,
} from "./questions-pot-settle-kit";
import { FITS, modes, parse, type Join } from "./questions-pot-vector-rows";
import { balance, expectOk, now, rentFor, send, type World } from "./setup";
import { POT, POT_ENTRY, POT_JOIN } from "./structs-questions";
import { ataOf, feeVaultTokenPda, setTokenAccount, tokenBalance } from "./usdc-kit";

const wallets: Address[] = [];
const sum = (xs: bigint[]) => xs.reduce((s, x) => s + x, 0n);
const zeros = (n: number) => new Uint8Array(n);

/** What a wallet or the fee vault gained across `act`, in the pot's currency. */
async function gain(read: () => Promise<bigint>, act: () => Promise<unknown>) {
  const before = await read();
  await act();
  return (await read()) - before;
}

/** A program address and its bump from its seeds. */
const derive = (seeds: ReadonlyUint8Array[]) => getProgramDerivedAddress({ programAddress: P.PROGRAM_ID, seeds });
const text = (s: string) => new TextEncoder().encode(s);

const account = (w: World, address: Address, data: Uint8Array, rent: bigint, owner: Address) =>
  w.client.svm.setAccount({
    address,
    data,
    executable: false,
    lamports: lamports(rent),
    programAddress: owner,
    space: BigInt(data.length),
  });

export async function replay(line: string, usdc = false, index = 0) {
  const row = parse(line);
  const money = row.big[0]! + row.big[1]! + row.big[2]! + row.joins.reduce((s, j) => s + j.amount + j.turbo, 0n);
  if (money > FITS) return false;
  const [prize, openingFee, sponsorPart, feeBps, capBps, oneSidedBps, shareBps, turboFeeBps, winners] = row.big;
  const w = await potWorld();
  const at = await openPot(w, ask(w, { usdc }));
  expectOk(at.sent);
  const wanted = Math.max(0, ...row.joins.map((j) => j.wallet)) + 1;
  while (wallets.length < wanted) wallets.push((await generateKeyPairSigner()).address);
  const baker = (i: number) => wallets[i]!;
  const sponsor = (await generateKeyPairSigner()).address;
  const pot = readPot(w, at.pot);
  // A SOL wallet holds what it needs to take any payout; a USDC wallet has its (empty) account.
  for (const a of [...wallets.slice(0, wanted), sponsor]) {
    if (usdc) setTokenAccount(w.client, await ataOf(a, w.mint), w.mint, a, 0n);
    else account(w, a, zeros(0), 10n ** 9n, P.SYSTEM_PROGRAM_ID);
  }
  // The pot's currency, read from the balances and not from the Pot (which the close removes).
  const hold = async (a: Address) => (usdc ? tokenBalance(w, await ataOf(a, w.mint)) : balance(w, a));
  const fee = async () => (usdc ? tokenBalance(w, await feeVaultTokenPda(w.mint)) : balance(w, await P.feeVaultPda()));
  const opens = pot.opens_at as bigint;
  const lateAt = opens + row.period + 7n;

  // The entries the row's joins leave, in the order each wallet and answer first joined.
  const keys: string[] = [];
  const entries = new Map<string, { wallet: number; answer: number; joins: Join[] }>();
  for (const j of row.joins) {
    const key = `${j.wallet}:${j.answer}`;
    if (!entries.has(key)) {
      entries.set(key, { wallet: j.wallet, answer: j.answer, joins: [] });
      keys.push(key);
    }
    entries.get(key)!.joins.push(j);
  }
  const columns = ["pool", "late", "turbo", "late_turbo", "voucher", "late_voucher", "weighted", "weighted_turbo"];
  const books = Object.fromEntries(columns.map((c) => [c, Array(8).fill(0n)])) as Record<string, bigint[]>;
  // The prizes: a third place's pot part and the creator's own (a third of it), each with a Brot part of a tenth.
  const own = sponsorPart! / 3n;
  const place = sponsorPart! - own;
  const [brotPlace, brotOwn] = [place / 10n, own / 10n];
  let booked = prize! + openingFee! + sponsorPart! + brotPlace + brotOwn;
  const entryRent = rentFor(w, 192);
  let joinRent = 0n;
  const written: { address: Address; wallet: number; answer: number; joins: number }[] = [];
  for (const key of keys) {
    const e = entries.get(key)!;
    const f = {
      amount: sum(e.joins.map((j) => j.amount)),
      turbo: sum(e.joins.map((j) => j.turbo)),
      voucher: sum(e.joins.map((j) => (j.voucher ? j.amount : 0n))),
    };
    books.pool![e.answer]! += f.amount;
    books.turbo![e.answer]! += f.turbo;
    books.voucher![e.answer]! += f.voucher;
    booked += f.amount + f.turbo;
    const enc = getAddressEncoder();
    const [address, entryBump] = await derive([
      text("pot_entry"),
      enc.encode(at.pot),
      enc.encode(baker(e.wallet)),
      Uint8Array.of(e.answer),
    ]);
    const entry = encode(POT_ENTRY, {
      tag: 16,
      version: 1,
      bump: entryBump,
      answer: e.answer,
      pot: at.pot,
      baker: baker(e.wallet),
      ...f,
      late: 0n,
      late_turbo: 0n,
      late_voucher: 0n,
      weighted: 0n,
      weighted_turbo: 0n,
      guess: 0n,
      join_count: e.joins.length,
      joins_tallied: 0,
      pass: 0,
      flags: e.joins.some((j) => j.voucher) ? 2 : 0,
      _reserved: zeros(31),
    });
    account(w, address, entry, entryRent, P.PROGRAM_ID);
    for (const [i, j] of e.joins.entries()) {
      const [joinAt, joinBump] = await derive([
        text("pot_join"),
        enc.encode(address),
        new Uint8Array(new Uint32Array([i]).buffer),
      ]);
      const join = encode(POT_JOIN, {
        tag: 17,
        version: 1,
        bump: joinBump,
        answer: e.answer,
        entry: address,
        pot: at.pot,
        baker: baker(e.wallet),
        index: i,
        joined_at: j.late ? lateAt : opens + j.t,
        joined_slot: 1n,
        amount: j.amount,
        turbo_amount: j.turbo,
        flags: j.voucher ? 4 : 0,
        usd_micros: 0n,
        price_publish_time: 0n,
        _reserved: zeros(7),
      });
      joinRent = BigInt(rentFor(w, join.length));
      account(w, joinAt, join, joinRent, P.PROGRAM_ID);
    }
    written.push({ address, wallet: e.wallet, answer: e.answer, joins: e.joins.length });
  }
  const voidRow = row.verdict.startsWith("Void");
  patchAccount(w, at.pot, POT, {
    status: P.Status.InReview,
    answer_count: row.answers,
    void_reason: row.verdict === "VoidHouse" ? 1 : row.verdict === "VoidOutside" ? 2 : 0,
    final_at: now(w.client),
    entries_close_at: opens + row.period,
    books,
    prize_lamports: prize,
    opening_fee: openingFee,
    opening_brot_part: openingFee,
    sponsors: [{ sponsor, amount: place, brot_part: brotPlace }, ...pot.sponsors.slice(1)],
    creator_prize_lamports: own,
    creator_prize_brot: brotOwn,
    fee_bps: Number(feeBps),
    fee_cap_bps: Number(capBps),
    one_sided_fee_bps: Number(oneSidedBps),
    creator_share_bps: Number(shareBps),
    turbo_fee_bps: Number(turboFeeBps),
    entry_count: written.length,
    join_count: row.joins.length,
    joins_tallied: 0,
    first_baker: row.joins[0] ? baker(row.joins[0].wallet) : pot.first_baker,
    snapshot: { ...pot.snapshot, booked_in: booked },
  });
  patchCake(w, at.cake, {
    state: 1,
    winners: Number(winners),
    info_at: row.joins.some((j) => j.late) ? lateAt : 0n,
  });
  if (usdc) setTokenAccount(w.client, at.tokenVault, w.mint, at.vault, booked);
  else account(w, at.vault, zeros(0), booked + rentFor(w, 0), P.PROGRAM_ID);

  const page = 1 + (index % 3);
  const tally = async () => {
    for (const e of written) {
      for (let from = 0; from < e.joins; from += page) {
        const count = Math.min(page, e.joins - from);
        expectOk(await send(w, [await potTallyIx(at, e.address, baker(e.wallet), from, count)]));
      }
    }
  };
  // A decided pot reads weights, so it is tallied first; a void reads none and is tallied after, for the rents.
  if (!voidRow) await tally();
  expectOk(await send(w, [await potFinalizeIx(at)]));
  if (voidRow) await tally();
  const done = readPot(w, at.pot);
  const s = done.snapshot;
  expect([
    modes[done.settle_mode],
    s.early_right,
    s.early_wrong,
    s.weighted_right,
    s.fee,
    s.share,
    done.share_from_fee,
    s.distributable,
    s.turbo_fee,
    s.turbo_distributable,
  ]).toEqual([
    row.mode,
    row.snap[0],
    row.snap[1],
    row.snap[2],
    row.snap[4],
    row.snap[5],
    row.snap[6],
    row.snap[8],
    row.snap[11],
    row.snap[12],
  ]);

  // Each entry: the wallet's payout read from its balance (a SOL wallet's rents apart).
  for (const e of written) {
    const settle = async () => expectOk(await send(w, [await settleEntryIx(w, at, baker(e.wallet), e.answer)]));
    const got = await gain(() => hold(baker(e.wallet)), settle);
    const rents = usdc ? 0n : BigInt(entryRent) + joinRent * BigInt(e.joins);
    const want = row.entries.find((x) => x[0] === e.wallet && x[1] === e.answer)!;
    expect(got - rents).toBe(want[3]! + want[6]!);
  }
  const oneSided = sum(row.entries.map((x) => x[4] as bigint));
  const toFeeVault = sum(row.entries.map((x) => x[5] as bigint));
  const after = readPot(w, at.pot);
  // What Brot's fee collection moves: what it keeps, the Turbo's fee and, when one side held the money, the one-sided fees.
  const kept = row.snap[9]! + row.snap[11]! + (row.mode === "OneSided" ? oneSided : 0n);
  expect(
    await gain(
      () => fee(),
      async () => expectOk(await send(w, [await collectFeeIx(w, at)])),
    ),
  ).toBe(kept);
  const creator = () => hold(after.creator);
  const shareGot =
    after.creator_share_settled === 0
      ? await gain(creator, async () => expectOk(await send(w, [await shareIx(w, at, after.creator)])))
      : 0n;
  expect(shareGot).toBe(row.snap[5]!);
  const prizeGot = await gain(creator, async () => expectOk(await send(w, [await prizeIx(w, at, after.creator)])));
  expect(prizeGot).toBe(row.snap[10]!);
  // The prizes come back by the mode: the pot part unless the pot split, Brot's part on a void only.
  const back = (pot: bigint, brot: bigint) => (row.mode === "Split" ? 0n : pot) + (voidRow ? brot : 0n);
  const sponsorOf = (who: Address) => async () => expectOk(await send(w, [await sponsorPrizeIx(w, at, who)]));
  const placeGot = await gain(() => hold(sponsor), sponsorOf(sponsor));
  expect(placeGot).toBe(back(place, brotPlace));
  // The creator's own prize of nothing holds no place (`SponsorNotInPot`).
  const ownGot = own > 0n ? await gain(creator, sponsorOf(after.creator)) : 0n;
  expect(ownGot).toBe(back(own, brotOwn));
  // The close sends the fee vault Brot's prize parts no void returned and the floors' dust: what is left of the booked.
  const brotKept = voidRow ? 0n : brotPlace + brotOwn;
  const paidOut = sum(row.entries.map((x) => (x[3] as bigint) + (x[6] as bigint))) + toFeeVault;
  const dust = booked - paidOut - kept - row.snap[5]! - row.snap[10]! - placeGot - ownGot - brotKept;
  const toFeeAtClose = await gain(
    () => fee(),
    async () => {
      const closed = expectOk(await send(w, [await potCloseIx(w, at, after.creator)]));
      expect((closed.events.find((e) => e.name === "PotClosed")!.data as any).dust).toBe(dust);
    },
  );
  if (usdc) expect(toFeeAtClose).toBe(dust + brotKept);
  expect(dust >= 0n && dust <= BigInt(2 * written.length + 1)).toBe(true);
  expect(gone(w, at.pot) && gone(w, at.vault)).toBe(true);
  for (const e of written) expect(gone(w, e.address)).toBe(true);
  return { voidRow, mode: row.mode };
}
