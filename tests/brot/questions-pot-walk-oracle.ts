/**
 * Purpose: the walk's oracle of what each payee of a pot must receive (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.6),
 *          worked out from the joins the test itself made (who, which answer, how much, when, a Turbo, a voucher's
 *          principal) and the opening's terms, with the SDK's money math (`@brot/sdk/read`, which replays Sprint 48's
 *          24,000 vectors) and never from the program's stored books: each baker's total, the creator's (share, opening
 *          return, own prize), each sponsor's, and the fee vault's floor, so a unit sent to the wrong payee fails where a
 *          single sum would not.
 * Version: 0.1.0
 * Sprint:  50 (the fix round, item 8)
 */
import {
  answerSums,
  curveWeight,
  potEntryPayout,
  potEntryTurbo,
  PotSettleMode,
  potSnapshot,
  potTurboSnapshot,
  refundSums,
  weightedAmount,
  type AnswerBook,
} from "@brot/sdk/read";
import type { Address } from "@solana/kit";

export type Join = { baker: Address; answer: number; amount: bigint; turbo: bigint; voucher: boolean; at: bigint };
export type Place = { holder: Address; pot: bigint; brot: bigint };
export type Played = {
  joins: Join[];
  answers: number;
  /** The Cake's winners as a mask; zero for a void or a pot with no result. */
  winners: number;
  /** A void's class (a technical failure returns Brot's fee too), `null` for a result. */
  voidClass: "HouseFailure" | "OutsideCause" | null;
  /** The Cake's `info_at`, zero for none: a join at or after it is late. */
  info: bigint;
  opens: bigint;
  closes: bigint;
  creator: Address;
  first: Address | null;
  house: boolean;
  /** The house cancelled it: Brot's part of a prize comes back as on a void. */
  houseCancel?: boolean;
  prize: bigint;
  openingFee: bigint;
  places: Place[];
  terms: { feeBps: number; capBps: number; oneSidedBps: number; shareBps: number; turboBps: number };
};

const sum = (xs: bigint[]) => xs.reduce((s, x) => s + x, 0n);

/** What every payee ends with, and what the pot booked in. */
export function expected(p: Played) {
  const early = (j: Join) => !(p.info !== 0n && j.at >= p.info);
  const clamp = (t: bigint) => (t < p.opens ? p.opens : t > p.closes ? p.closes : t);
  const books: AnswerBook[] = Array.from({ length: p.answers }, () => ({
    pool: 0n,
    late: 0n,
    turbo: 0n,
    lateTurbo: 0n,
    weighted: 0n,
    weightedTurbo: 0n,
  }));
  type E = { baker: Address; answer: number; amount: bigint; late: bigint; turbo: bigint; lateTurbo: bigint } & {
    voucher: bigint;
    lateVoucher: bigint;
    weighted: bigint;
    weightedTurbo: bigint;
  };
  const entries = new Map<string, E>();
  for (const j of p.joins) {
    const key = `${j.baker}:${j.answer}`;
    const e = entries.get(key) ?? {
      baker: j.baker,
      answer: j.answer,
      amount: 0n,
      late: 0n,
      turbo: 0n,
      lateTurbo: 0n,
      voucher: 0n,
      lateVoucher: 0n,
      weighted: 0n,
      weightedTurbo: 0n,
    };
    entries.set(key, e);
    const book = books[j.answer]!;
    const weight = curveWeight(p.opens, p.closes, clamp(j.at));
    const [w, wt] = [weightedAmount(j.amount, weight), weightedAmount(j.turbo, weight)];
    e.amount += j.amount;
    e.turbo += j.turbo;
    book.pool += j.amount;
    book.turbo += j.turbo;
    if (j.voucher) e.voucher += j.amount;
    if (early(j)) {
      e.weighted += w;
      e.weightedTurbo += wt;
      book.weighted += w;
      book.weightedTurbo += wt;
    } else {
      e.late += j.amount;
      e.lateTurbo += j.turbo;
      if (j.voucher) e.lateVoucher += j.amount;
      book.late += j.amount;
      book.lateTurbo += j.turbo;
    }
  }
  const sums = p.voidClass ? refundSums(books) : answerSums(books, p.winners);
  const snap = potSnapshot({
    verdict: p.voidClass ? { kind: "Void", voidClass: p.voidClass } : { kind: "Decided" },
    sums,
    guess: false,
    prize: p.prize,
    openingFee: p.openingFee,
    sponsorPrize: sum(p.places.map((x) => x.pot)),
    feeBps: p.terms.feeBps,
    feeCapBps: p.terms.capBps,
    oneSidedFeeBps: p.terms.oneSidedBps,
    creatorShareBps: p.terms.shareBps,
  });
  const turbo = potTurboSnapshot(snap.mode, sums, p.terms.turboBps);
  const rule = {
    mode: snap.mode,
    weightedRight: snap.weightedRight,
    wrong: snap.wrong,
    distributable: snap.distributable,
    oneSidedFeeBps: p.terms.oneSidedBps,
  };
  const wallets = new Map<Address, bigint>();
  const pay = (who: Address, amount: bigint) => wallets.set(who, (wallets.get(who) ?? 0n) + amount);
  let toFee = 0n;
  let oneSidedFees = 0n;
  for (const e of entries.values()) {
    const won = ((p.winners >> e.answer) & 1) === 1;
    const out = potEntryPayout(rule, { ...e, won }, e.baker === p.first);
    const back = potEntryTurbo(snap.mode, won, turbo, sums.weightedTurboRight, e);
    pay(e.baker, out.amount + back);
    toFee += out.voucherToFee;
    oneSidedFees += out.oneSidedFee;
  }
  const split = snap.mode === PotSettleMode.Split;
  const returnsBrot = p.voidClass !== null || p.houseCancel === true;
  let brotKept = 0n;
  for (const place of p.places) {
    pay(place.holder, (split ? 0n : place.pot) + (returnsBrot ? place.brot : 0n));
    brotKept += returnsBrot ? 0n : place.brot;
  }
  pay(p.creator, snap.toOpener);
  const houseShare = p.house ? snap.share : 0n;
  if (!p.house) pay(p.creator, snap.share);
  const kept = snap.brotKeeps + turbo.fee + houseShare + (snap.mode === PotSettleMode.OneSided ? oneSidedFees : 0n);
  const booked =
    sum(p.joins.map((j) => j.amount + j.turbo)) + p.prize + p.openingFee + sum(p.places.map((x) => x.pot + x.brot));
  const paid = sum([...wallets.values()]);
  // The fee vault ends with what is left: at least what Brot keeps and the voucher principal and its prize parts, and the
  // floors' dust beyond that, which the books bound by a unit or two an entry.
  return {
    wallets,
    booked,
    floor: kept + toFee + brotKept,
    rest: booked - paid,
    entries: entries.size,
    mode: snap.mode,
  };
}
