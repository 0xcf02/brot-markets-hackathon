/**
 * Purpose: the on-chain snapshot and payouts equal Sprint 48's vectors to the unit (QUESTION-FORMATS-SPEC 1.0.5 section
 *          15; the sprint's item 4): rows of `tests/vectors/pot-vectors.csv` (the named ones and every 15th random one)
 *          replayed through the binary. A real pot is opened, then its Pot, its entries and its Cake are written as the
 *          row's joins leave them (the weights from the curve, written here apart from the program's), its vault funded
 *          with exactly what the row booked in; `pot_finalize` and `pot_settle_entry` then run, and the stored snapshot,
 *          every entry's payout, one-sided fee, voucher principal to the fee vault and Turbo equal the row's, to the
 *          unit; the fee, the share, the prize, the sponsor's prize and the close follow, and the vault ends empty.
 *          Needs the SBF build. Filter: `bun test tests/ -t "pot vectors"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { readFileSync } from "node:fs";

import { describe, expect, test } from "bun:test";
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
  prizeIx,
  settleEntryIx,
  shareIx,
  sponsorPrizeIx,
} from "./questions-pot-settle-kit";
import { expectOk, now, rentFor, send } from "./setup";
import { POT, POT_ENTRY } from "./structs-questions";

type Join = {
  wallet: number;
  answer: number;
  t: bigint;
  amount: bigint;
  turbo: bigint;
  voucher: boolean;
  late: boolean;
};

/** The plateau curve in basis points, written here from the specification and not from the program. */
function weightAt(period: bigint, t: bigint): bigint {
  const knee = period / 2n;
  if (t <= knee) return 10_000n;
  const w = 500n + (9_500n * (period - t)) / (period - knee);
  return w < 1n ? 1n : w;
}
const weighted = (amount: bigint, w: bigint) =>
  amount === 0n ? 0n : (amount * w) / 10_000n < 1n ? 1n : (amount * w) / 10_000n;

function parse(line: string) {
  const [, inputs, outputs] = line.split(",") as [string, string, string];
  const f = inputs.split(";");
  const joins: Join[] = (f[13] ?? "")
    .split("|")
    .filter(Boolean)
    .map((j) => {
      const [wallet, answer, t, amount, turbo, voucher, late] = j.split(":") as string[];
      return {
        wallet: Number(wallet),
        answer: Number(answer),
        t: BigInt(t!),
        amount: BigInt(amount!),
        turbo: BigInt(turbo!),
        voucher: voucher === "1",
        late: late === "1",
      };
    });
  const o = outputs.split(";");
  const entries = (o[14] ?? "")
    .split("|")
    .filter(Boolean)
    .map((e) => e.split(":").map((x, i) => (i < 2 ? Number(x) : BigInt(x))) as [number, number, ...bigint[]]);
  return {
    name: f[0]!,
    answers: Number(f[1]),
    period: BigInt(f[2]!),
    verdict: f[3]!,
    big: f.slice(4, 13).map((x) => BigInt(x)) as bigint[],
    joins,
    mode: o[0]!,
    snap: o.slice(1, 14).map((x) => BigInt(x)),
    entries,
  };
}

const wallets: Address[] = [];
const modes = ["Split", "OneSided", "NobodyRight", "Refund"];
const all = readFileSync("tests/vectors/pot-vectors.csv", "utf8")
  .split("\n")
  .filter((l) => l.startsWith("pot,"));
const rows = all.filter((l, i) => !l.includes(",ERR:") && (!l.startsWith("pot,random") || i % 15 === 0));

/** A row whose money no account can hold (the host rows that probe u64's edge) is for the host tests. */
const FITS = (1n << 62n) - 1n;

async function replay(line: string) {
  const row = parse(line);
  const money = row.big[0]! + row.big[1]! + row.big[2]! + row.joins.reduce((s, j) => s + j.amount + j.turbo, 0n);
  if (money > FITS) return false;
  const [prize, openingFee, sponsorPart, feeBps, capBps, oneSidedBps, shareBps, turboFeeBps, winners] = row.big;
  const w = await potWorld();
  const at = await openPot(w, ask(w, {}));
  expectOk(at.sent);
  const wanted = Math.max(0, ...row.joins.map((j) => j.wallet)) + 1;
  while (wallets.length < wanted) wallets.push((await generateKeyPairSigner()).address);
  const baker = (i: number) => wallets[i]!;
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
  const books = Object.fromEntries(
    ["pool", "late", "turbo", "late_turbo", "voucher", "late_voucher", "weighted", "weighted_turbo"].map((c) => [
      c,
      Array(8).fill(0n),
    ]),
  ) as Record<string, bigint[]>;
  let booked = prize! + openingFee! + sponsorPart!;
  const written: { key: string; address: Address; wallet: number; answer: number; amount: bigint }[] = [];
  for (const key of keys) {
    const e = entries.get(key)!;
    const sum = (f: (j: Join) => bigint) => e.joins.reduce((s, j) => s + f(j), 0n);
    const f = {
      amount: sum((j) => j.amount),
      late: sum((j) => (j.late ? j.amount : 0n)),
      turbo: sum((j) => j.turbo),
      late_turbo: sum((j) => (j.late ? j.turbo : 0n)),
      voucher: sum((j) => (j.voucher ? j.amount : 0n)),
      late_voucher: sum((j) => (j.voucher && j.late ? j.amount : 0n)),
      weighted: sum((j) => (j.late ? 0n : weighted(j.amount, weightAt(row.period, j.t)))),
      weighted_turbo: sum((j) => (j.late ? 0n : weighted(j.turbo, weightAt(row.period, j.t)))),
    };
    for (const [name, value] of Object.entries(f)) books[name === "amount" ? "pool" : name]![e.answer]! += value;
    booked += f.amount + f.turbo;
    const enc = getAddressEncoder();
    const [address, bump] = await getProgramDerivedAddress({
      programAddress: P.PROGRAM_ID,
      seeds: [
        new TextEncoder().encode("pot_entry"),
        enc.encode(at.pot),
        enc.encode(baker(e.wallet)),
        Uint8Array.of(e.answer),
      ],
    });
    const data = encode(POT_ENTRY, {
      tag: 16,
      version: 1,
      bump,
      answer: e.answer,
      pot: at.pot,
      baker: baker(e.wallet),
      ...f,
      guess: 0n,
      join_count: e.joins.length,
      joins_tallied: e.joins.length,
      pass: 0,
      flags: e.joins.some((j) => j.voucher) ? 2 : 0,
      _reserved: new Uint8Array(31),
    });
    w.client.svm.setAccount({
      address,
      data,
      executable: false,
      lamports: lamports(rentFor(w, 192)),
      programAddress: P.PROGRAM_ID,
      space: 192n,
    });
    written.push({ key, address, wallet: e.wallet, answer: e.answer, amount: f.amount });
  }
  const sponsor = (await generateKeyPairSigner()).address;
  const voidReason = row.verdict === "VoidHouse" ? 1 : row.verdict === "VoidOutside" ? 2 : 0;
  const pot = readPot(w, at.pot);
  patchAccount(w, at.pot, POT, {
    status: P.Status.InReview,
    answer_count: row.answers,
    void_reason: voidReason,
    final_at: now(w.client),
    books,
    prize_lamports: prize,
    opening_fee: openingFee,
    opening_brot_part: openingFee,
    sponsors: [{ sponsor, amount: sponsorPart, brot_part: 0n }, ...pot.sponsors.slice(1)],
    fee_bps: Number(feeBps),
    fee_cap_bps: Number(capBps),
    one_sided_fee_bps: Number(oneSidedBps),
    creator_share_bps: Number(shareBps),
    turbo_fee_bps: Number(turboFeeBps),
    entry_count: written.length,
    join_count: row.joins.length,
    joins_tallied: row.joins.length,
    first_baker: row.joins[0] ? baker(row.joins[0].wallet) : pot.first_baker,
    snapshot: { ...pot.snapshot, booked_in: booked },
  });
  patchCake(w, at.cake, { state: 1, winners: Number(winners) });
  w.client.svm.setAccount({
    address: at.vault,
    data: new Uint8Array(),
    executable: false,
    lamports: lamports(booked + rentFor(w, 0)),
    programAddress: P.PROGRAM_ID,
    space: 0n,
  });

  expectOk(await send(w, [await potFinalizeIx(at)]));
  const done = readPot(w, at.pot);
  const s = done.snapshot;
  const [fee, share, distributable, tfee, tdist] = [
    s.fee,
    s.share,
    s.distributable,
    s.turbo_fee,
    s.turbo_distributable,
  ];
  expect([
    modes[done.settle_mode],
    s.early_right,
    s.early_wrong,
    s.weighted_right,
    fee,
    share,
    done.share_from_fee,
    distributable,
    tfee,
    tdist,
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
  for (const e of written) {
    const sent = expectOk(await send(w, [await settleEntryIx(w, at, baker(e.wallet), e.answer)]));
    const ev = sent.events.find((x) => x.name === "PotEntrySettled")!.data;
    const want = row.entries.find((x) => x[0] === e.wallet && x[1] === e.answer)!;
    expect([ev.paid, ev.one_sided_fee, ev.voucher_to_fee, ev.turbo_paid]).toEqual([want[3], want[4], want[5], want[6]]);
  }
  expectOk(await send(w, [await collectFeeIx(w, at)]));
  const after = readPot(w, at.pot);
  if (after.creator_share_settled === 0) expectOk(await send(w, [await shareIx(w, at, after.creator)]));
  expectOk(await send(w, [await prizeIx(w, at, after.creator)]));
  expectOk(await send(w, [await sponsorPrizeIx(w, at, sponsor)]));
  expectOk(await send(w, [await potCloseIx(w, at, after.creator)]));
  expect(gone(w, at.pot) && gone(w, at.vault)).toBe(true);
  return true;
}

describe("pot vectors", () => {
  test(`${rows.length} rows of pot-vectors.csv replayed through the binary equal the oracle to the unit`, async () => {
    expect(rows.length > 100).toBe(true);
    let replayed = 0;
    for (const line of rows) {
      try {
        replayed += (await replay(line)) ? 1 : 0;
      } catch (error) {
        console.error((error as Error).stack);
        throw new Error(`row ${line.slice(0, 80)}: ${(error as Error).message}`);
      }
    }
    console.log(`pot vectors: ${replayed} of ${rows.length} rows replayed through the binary`);
    expect(replayed > 100).toBe(true);
  }, 900_000);
});
