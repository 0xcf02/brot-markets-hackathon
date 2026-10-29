/**
 * Purpose: the five kinds of tests/vectors/fornada-vectors.csv (programs/brot-markets/tests/math_vectors_fornada.rs):
 *          a ticket's combination, the winning stake, the Fornada's settlement, one ticket's payout and the stake
 *          ceiling rounded down, passed to
 *          `@brot/sdk/read` and printed as the Rust wrote them. The same calls as the Bun replay
 *          (tests/sdk/fornada-vectors.test.ts).
 * Version: 0.1.1 (the review round: the stake ceiling)
 * Sprint:  30 (the Fornada)
 */
import {
  comboOf,
  fornadaSettle,
  FornadaOutcome,
  ticketEligible,
  ticketPayout,
  usdLamportsFloor,
  winningStake,
} from "@brot/sdk/read";

import { attempt, shown } from "./outcome";

function settleRow([stakes, rolloverIn, winning, allVoid, feeBps, houseShareBps, cap]) {
  const input = {
    stakes: BigInt(stakes),
    rolloverIn: BigInt(rolloverIn),
    winning: BigInt(winning),
    allVoid: allVoid === "1",
    feeBps: Number(feeBps),
    houseShareBps: Number(houseShareBps),
    rolloverCap: BigInt(cap),
  };
  const result = attempt(() => fornadaSettle(input));
  if (!result.ok) return result.text;
  const s = result.value;
  return `${FornadaOutcome[s.outcome]};${s.fee};${s.houseShare};${s.payoutPool};${s.payoutBase};${s.rolloverOut}`;
}

function ticketRow([outcome, combo, legs, yes, voided, stake, pool, base]) {
  const eligible = ticketEligible(FornadaOutcome[outcome], Number(combo), Number(legs), Number(yes), Number(voided));
  const result = attempt(() => ticketPayout(BigInt(stake), eligible, BigInt(pool), BigInt(base)));
  return result.ok ? `${eligible ? 1 : 0};${result.value}` : result.text;
}

export const FORNADA_ROWS = {
  fornada_combo: ([legs, ...picks]) => String(comboOf(picks.map(Number), Number(legs))),
  fornada_winning: ([legs, yes, voided, ...stakes]) =>
    shown(attempt(() => winningStake(stakes.map(BigInt), Number(legs), Number(yes), Number(voided)))),
  fornada_settle: settleRow,
  fornada_ticket: ticketRow,
  fornada_ceiling: ([usd, price, exponent]) =>
    shown(attempt(() => usdLamportsFloor(BigInt(usd), BigInt(price), Number(exponent)))),
};
