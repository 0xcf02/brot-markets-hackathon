/**
 * Purpose: the Fornada's math (V5-PROGRAM-SPEC 1.0.9 section 5.15, Sprint 30): the combination a ticket's picks make,
 *          the winning stake the legs' results leave, the settlement (Brot's fee, the house share, the pool the eligible
 *          tickets share, the rollover and the cap's refund) and one ticket's payout. Mirrors
 *          programs/brot-markets/src/math/fornada.rs; tests/sdk/fornada-vectors.test.ts replays its vector file.
 * Version: 0.1.1 (the review round: the cap read from the Fornada, fixed at its creation)
 * Sprint:  30 (the Fornada)
 *
 * Fees round up and payouts down, as for a campaign; `fee + share + pool + rollover = stakes + rollover in` exactly.
 * With no winner the pot rolls over net of the fee and the share, and when a cap is set what exceeds it is refunded to
 * the tickets pro rata; with every leg voided every ticket is refunded and the rollover received rolls on.
 */
import type { Fornada } from "../../idl/generated/accounts";
import { FornadaOutcome, Side } from "../../idl/generated/types";
import { refuse } from "../errors";
import { argU16, argU64, toU64 } from "./integers";
import { bpsCeil, mulDivFloor } from "./rounding";

/** The combinations a Fornada of five legs can hold. */
export const FORNADA_COMBOS = 32;

/** The mask of `legs` legs, one bit each: 0 for none, 7 for three, 31 for five (`legs_mask`). */
export function legsMask(legs: number): number {
  return legs <= 0 || legs > 8 ? 0 : legs === 8 ? 0xff : (1 << legs) - 1;
}

/** True when a ticket of `combo` has every pick right on the legs not voided (`combo_wins`). */
export function comboWins(combo: number, legs: number, yes: number, voided: number): boolean {
  return ((combo ^ yes) & ~voided & legsMask(legs) & 0xff) === 0;
}

/** The combination of a ticket's picks: bit i for a YES (`Side.Yes`, 0) on leg i; picks past `legs` unread. */
export function comboOf(picks: readonly number[], legs: number): number {
  let combo = 0;
  for (let leg = 0; leg < Math.min(legs, 5, picks.length); leg++) {
    if (picks[leg] === Side.Yes) combo |= 1 << leg;
  }
  return combo;
}

/** The stakes of the winning combinations (`winning_stake`). */
export function winningStake(comboStake: readonly bigint[], legs: number, yes: number, voided: number): bigint {
  let sum = 0n;
  const count = legsMask(Math.min(legs, 5)) + 1;
  for (let combo = 0; combo < count && combo < comboStake.length; combo++) {
    if (comboWins(combo, legs, yes, voided)) sum = toU64(sum + argU64(comboStake[combo], "stake"));
  }
  return sum;
}

/** What `fornada_settle` reads (`SettleInput`). */
export type FornadaSettleInput = {
  stakes: bigint;
  rolloverIn: bigint;
  winning: bigint;
  allVoid: boolean;
  feeBps: number;
  houseShareBps: number;
  rolloverCap: bigint;
};

/** What `fornada_settle` stores (`Settlement`). */
export type FornadaSettlement = {
  outcome: FornadaOutcome;
  fee: bigint;
  houseShare: bigint;
  payoutPool: bigint;
  payoutBase: bigint;
  rolloverOut: bigint;
};

/** `(rollover, excess)` of `amount` under `cap`: the cap only when set, a ticket can take the refund, and exceeded. */
function capped(amount: bigint, cap: bigint, stakes: bigint): [bigint, bigint] {
  return cap > 0n && stakes > 0n && amount > cap ? [cap, amount - cap] : [amount, 0n];
}

/** The settlement (`settle`): `MathOverflow` when the winning stake exceeds the stakes or the parts exceed the pot. */
export function fornadaSettle(i: FornadaSettleInput): FornadaSettlement {
  const [stakes, rolloverIn, winning, cap] = [i.stakes, i.rolloverIn, i.winning, i.rolloverCap].map((v) =>
    argU64(v, "amount"),
  );
  [i.feeBps, i.houseShareBps].forEach((bps) => argU16(bps, "bps"));
  const pot = toU64(stakes + rolloverIn);
  if (i.allVoid) {
    const [rolloverOut, excess] = capped(rolloverIn, cap, stakes);
    const payoutPool = toU64(stakes + excess);
    return { outcome: FornadaOutcome.AllVoid, fee: 0n, houseShare: 0n, payoutPool, payoutBase: stakes, rolloverOut };
  }
  if (winning > stakes) refuse("MathOverflow");
  const fee = bpsCeil(stakes - winning, i.feeBps);
  const houseShare = bpsCeil(stakes, i.houseShareBps);
  if (fee > pot || houseShare > pot - fee) refuse("MathOverflow");
  const net = pot - fee - houseShare;
  if (winning > 0n) {
    return { outcome: FornadaOutcome.Winners, fee, houseShare, payoutPool: net, payoutBase: winning, rolloverOut: 0n };
  }
  const [rolloverOut, excess] = capped(net, cap, stakes);
  return { outcome: FornadaOutcome.NoWinner, fee, houseShare, payoutPool: excess, payoutBase: stakes, rolloverOut };
}

/** True when a ticket of `combo` takes a part of the pool (`ticket_eligible`). */
export function ticketEligible(
  outcome: FornadaOutcome,
  combo: number,
  legs: number,
  yes: number,
  voided: number,
): boolean {
  if (outcome === FornadaOutcome.Winners) return comboWins(combo, legs, yes, voided);
  return outcome === FornadaOutcome.NoWinner || outcome === FornadaOutcome.AllVoid;
}

/** One ticket's payout, `floor(stake × pool ÷ base)` when eligible, 0 otherwise or over an empty base. */
export function ticketPayout(stake: bigint, eligible: boolean, pool: bigint, base: bigint): bigint {
  if (!eligible || base === 0n) return 0n;
  return mulDivFloor(argU64(stake, "stake"), argU64(pool, "pool"), argU64(base, "base"));
}

/** What `fornada_settle_ticket` pays a stored ticket of a settled Fornada: `null` before it settles. */
export function ticketOwed(fornada: Fornada, ticket: { combo: number; stake: bigint }): bigint | null {
  if (fornada.outcome === FornadaOutcome.Unset) return null;
  const eligible = ticketEligible(fornada.outcome, ticket.combo, fornada.legCount, fornada.legsYes, fornada.legsVoid);
  return ticketPayout(ticket.stake, eligible, fornada.payoutPool, fornada.payoutBase);
}

/**
 * The settlement a Fornada would make now, from its stored books, the results recorded and its own rollover cap, fixed
 * at its creation (Sprint 30's review round, [FD 2026-10-29]).
 */
export function fornadaSettlementOf(fornada: Fornada): FornadaSettlement {
  const voided = fornada.legsVoid;
  return fornadaSettle({
    stakes: fornada.stakesTotal,
    rolloverIn: fornada.rolloverIn,
    winning: winningStake(fornada.comboStake, fornada.legCount, fornada.legsYes, voided),
    allVoid: voided === legsMask(fornada.legCount),
    feeBps: fornada.feeBps,
    houseShareBps: fornada.houseShareBps,
    rolloverCap: fornada.rolloverCap,
  });
}
