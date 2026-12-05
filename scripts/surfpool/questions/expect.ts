/**
 * Purpose: the scenario's own expectation of a campaign's or a pot's snapshot, recomputed with the SDK's PURE functions (`snapshot`,
 *          `potSnapshot`, whose mirror replays the Rust vectors) fed by what the run sent (the stakes, ./facts.ts) and what the config holds
 *          (its rates, the opening's quote), never by the account under test; then compared field by field with what the program stored,
 *          together with the rates it copied, its settle mode and its void reason (red team F2). The fee vault's expected gain (what Brot
 *          keeps, plus a stated dust) is returned for ./campaign-pay.ts and ./pot-pay.ts to hold the vault to.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import type { Address } from "@solana/kit";

import {
  addGuessJoin,
  emptyGuessSums,
  guessPotSums,
  Origin,
  potSnapshot,
  PotSettleMode,
  SettleMode,
  snapshot,
  voidClassOf,
  type Campaign,
  type Pot,
  type PotSums,
  type VoidReason,
} from "@brot/sdk/read";

import type { Cx } from "./campaign-flow";
import type { JoinFact, Rates } from "./facts";
import { check } from "./world";

/** What the scenario says the question became. */
export type Expect = {
  outcome: "Yes" | "No" | "Void";
  /** The reason a void carries, from the scenario (a Cake's `MissedWindow`, a stale feed); never read from the account. */
  voidReason?: VoidReason;
  /** A pot: the answers that won (a mask); a guess pot: the radius and the measure the scenario settled on. */
  winners?: number;
  guess?: { measured: bigint; radius: bigint };
  /** R3: a join after this Unix time (the crossing's) is late, returned whole. */
  lateAfter?: bigint;
};

const same = (label: string, expected: unknown, stored: unknown) =>
  check(
    expected === stored,
    `${label}: the scenario expects ${String(expected)}, the program stored ${String(stored)}`,
  );

/** The fee vault's expected gain from one question: what Brot keeps, in the question's currency. */
export type Kept = { brot: bigint; entries: number };

/** A campaign: its rates and its quote against the config's, then its snapshot against the one the stakes and the rates make. */
export function campaignExpect(
  cx: Cx,
  rates: Rates,
  quote: { prize: bigint; fee: bigint },
  c: Campaign,
  joins: JoinFact[],
  e: Expect,
): { snap: ReturnType<typeof snapshot>; kept: Kept } {
  const house = c.origin === Origin.House;
  const share = house ? rates.houseShareBps : rates.creatorShareBps;
  same("campaign fee_bps", rates.feeBps, c.feeBps);
  same("campaign one_sided_fee_bps", rates.oneSidedFeeBps, c.oneSidedFeeBps);
  same("campaign creator_share_bps", share, c.creatorShareBps);
  same("campaign turbo_surcharge_bps", rates.turboSurchargeBps, c.turboSurchargeBps);
  same("campaign turbo_fee_bps", rates.turboFeeBps, c.turboFeeBps);
  same("campaign prize", quote.prize, c.prizeLamports);
  same("campaign opening fee", quote.fee, c.openingFeeLamports);
  const late = (j: JoinFact) => e.lateAfter !== undefined && j.at > e.lateAfter;
  const side = (n: number, wantLate = false) =>
    joins.filter((j) => j.answer === n && late(j) === wantLate).reduce((s, j) => s + j.amount, 0n);
  const verdict =
    e.outcome === "Void"
      ? { kind: "Void" as const, voidClass: voidClassOf(e.voidReason!) ?? "HouseFailure" }
      : { kind: e.outcome };
  const snap = snapshot({
    ...{ verdict, yesTotal: side(0), noTotal: side(1), lateYes: side(0, true), lateNo: side(1, true) },
    ...{ prize: quote.prize, openingFee: quote.fee, feeBps: rates.feeBps, oneSidedFeeBps: rates.oneSidedFeeBps },
    ...{ creatorShareBps: share, creatorIsTeam: false },
  });
  same("campaign settle mode", snap.mode, c.settleMode);
  if (e.outcome === "Void") same("campaign void reason", e.voidReason, c.voidReason);
  for (const [name, mine, theirs] of [
    ["winning total", snap.winningTotal, c.winningTotal],
    ["losing total", snap.losingTotal, c.losingTotal],
    ["fee total", snap.feeTotal, c.feeTotal],
    ["creator share", snap.creatorShare, c.creatorShare],
    ["distributable", snap.distributable, c.distributable],
  ] as const)
    same(`campaign ${name}`, mine, theirs);
  // A house campaign's share is Brot's too (I12′).
  const brot = snap.brotKeeps + (house ? snap.creatorShare : 0n);
  return { snap, kept: { brot, entries: joins.length } };
}

/** A pot's sums from the scenario's own joins: plateau weights (the joins are made at once, weight 10,000), nothing late. */
function potSumsOf(joins: JoinFact[], e: Expect): PotSums {
  const won = (answer: number) => ((e.winners ?? 0) & (1 << answer)) !== 0;
  const sum = (pick: (j: JoinFact) => bigint, right: boolean) =>
    joins.filter((j) => won(j.answer) === right).reduce((s, j) => s + pick(j), 0n);
  const holders = new Set(joins.filter((j) => j.amount > 0n).map((j) => j.answer)).size;
  return {
    ...{ right: sum((j) => j.amount, true), wrong: sum((j) => j.amount, false) },
    ...{ weightedRight: sum((j) => j.amount, true), turboRight: sum((j) => j.turbo, true) },
    ...{ turboWrong: sum((j) => j.turbo, false), weightedTurboRight: sum((j) => j.turbo, true) },
    ...{ late: 0n, lateTurbo: 0n, holders },
  };
}

/** A guess pot's sums: the entries (a wallet's joins added) within the radius of the measure. */
function guessSumsOf(joins: JoinFact[], g: { measured: bigint; radius: bigint }): PotSums {
  const entries = new Map<Address, JoinFact>();
  for (const j of joins) {
    const was = entries.get(j.baker);
    entries.set(j.baker, was ? { ...was, amount: was.amount + j.amount, turbo: was.turbo + j.turbo } : { ...j });
  }
  const pass = emptyGuessSums();
  let early = 0n;
  let turbo = 0n;
  for (const j of entries.values()) {
    early += j.amount;
    turbo += j.turbo;
    addGuessJoin(
      pass,
      {
        ...{ guess: j.guess, amount: j.amount, turbo: j.turbo },
        weighted: j.amount,
        weightedTurbo: j.turbo,
        counts: true,
      },
      g.measured,
      g.radius,
    );
  }
  return guessPotSums(pass, early, turbo, 0n, 0n);
}

/** A pot: its rates and its quote against the config's, its mode and void reason against the scenario's, its snapshot against the recomputed one. */
export function potExpect(
  rates: Rates,
  quote: { prize: bigint; fee: bigint },
  p: Pot,
  joins: JoinFact[],
  e: Expect,
): { snap: ReturnType<typeof potSnapshot>; kept: Kept; sums: PotSums } {
  const house = p.origin === Origin.House;
  const share = house ? rates.houseShareBps : rates.creatorShareBps;
  same("pot fee_bps", rates.feeBps, p.feeBps);
  same("pot fee_cap_bps", rates.feeCapBps, p.feeCapBps);
  same("pot one_sided_fee_bps", rates.oneSidedFeeBps, p.oneSidedFeeBps);
  same("pot creator_share_bps", share, p.creatorShareBps);
  same("pot turbo_surcharge_bps", rates.turboSurchargeBps, p.turboSurchargeBps);
  same("pot turbo_fee_bps", rates.turboFeeBps, p.turboFeeBps);
  same("pot prize", quote.prize, p.prizeLamports);
  same("pot opening fee", quote.fee, p.openingFee);
  const guess = p.answerCount === 0;
  const sums =
    e.outcome === "Void"
      ? potSumsOf(joins, { ...e, winners: 0 })
      : guess
        ? guessSumsOf(joins, e.guess!)
        : potSumsOf(joins, e);
  const verdict =
    e.outcome === "Void"
      ? { kind: "Void" as const, voidClass: voidClassOf(e.voidReason!) ?? "HouseFailure" }
      : { kind: "Decided" as const };
  const snap = potSnapshot({
    ...{ verdict, sums, guess, prize: quote.prize, openingFee: quote.fee, sponsorPrize: 0n },
    ...{
      feeBps: rates.feeBps,
      feeCapBps: rates.feeCapBps,
      oneSidedFeeBps: rates.oneSidedFeeBps,
      creatorShareBps: share,
    },
  });
  same("pot settle mode", snap.mode, p.settleMode);
  same("pot void reason", e.outcome === "Void" ? e.voidReason : 0, p.voidReason);
  for (const [name, mine, theirs] of [
    ["fee", snap.fee, p.snapshot.fee],
    ["share", snap.share, p.snapshot.share],
    ["distributable", snap.distributable, p.snapshot.distributable],
  ] as const)
    same(`pot ${name}`, mine, theirs);
  // A house pot's share is Brot's: `potKept` adds it for a house origin (7.9).
  const brot = snap.brotKeeps + (house ? snap.share : 0n);
  for (const [name, mine, theirs] of [
    ["early right", sums.right, p.snapshot.earlyRight],
    ["early wrong", sums.wrong, p.snapshot.earlyWrong],
    ["weighted right", sums.weightedRight, p.snapshot.weightedRight],
  ] as const)
    if (e.outcome !== "Void") same(`pot ${name}`, mine, theirs);
  return { snap, kept: { brot, entries: joins.length }, sums };
}
void SettleMode;
void PotSettleMode;
