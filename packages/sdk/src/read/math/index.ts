/**
 * Purpose: the money and schedule math of the program as pure TypeScript, for previews, estimates and
 *          checks: the opening conversion and split, the fees, the creator share, the payouts, the
 *          finalize snapshot, the void returns, the entry close (TP 3.4.16); and, since Sprint 12, what a
 *          stored campaign owes (stored.ts: the pot rule, the opener's return, the creator share's status); and, since
 *          Sprint 13, the return a screen shows (shown.ts: the split only when the pot would split).
 * Version: 0.1.8 (Sprint 48: the pot of N answers, one file per Rust file of math/pot_*.rs, and today's
 *          voucher split, voucher-split.ts; 0.1.7, Sprint 45: a void's class with P-1's byte, campaign-void.ts;
 *          0.1.6, Sprint 30: the Fornada, fornada.ts; 0.1.5, Sprint 28: the Turbo pool, turbo.ts; 0.1.4, Sprint 26: the
 *          added prizes' rules, prize.ts; 0.1.3, Sprint 24: the schedule from the config's section, the question key)
 * Sprint:  05 (SDK: the math mirror); 12 (stored.ts); 13 (shown.ts); 24; 26; 28; 30; 45; 48
 *
 * Every function mirrors one Rust function of programs/brot-markets/src/math/ (or settlement/rules.rs),
 * with the same rounding and the same refusals, thrown as `BrotRefusal`. The data contract (TP 3.1):
 * the Rust pure functions generate the vectors in tests/vectors/, and tests/sdk/math-vectors.test.ts
 * replays every one of them here (X0.3). Amounts are bigint lamports; rates and exponents are numbers.
 */
export { houseFee, oneSidedFee } from "./fees";
export { POT_WEIGHT, curveWeight, weightedAmount } from "./pot-weight";
export { nobodyRightShare, potFee, potViable } from "./pot-fee";
export { answerBit, answerSums, nests, refundSums, type AnswerBook, type PotSums } from "./pot-sums";
export { potSnapshot, type PotInput, type PotSnap, type PotVerdict } from "./pot-snapshot";
export {
  potEntryPayout,
  weightedShare,
  type PotEntryAmounts,
  type PotEntryPayout,
  type PotEntryRule,
} from "./pot-payout";
export { potEntryTurbo, potTurboSnapshot, type PotEntryTurbo } from "./pot-turbo";
export {
  addGuessJoin,
  emptyGuessSums,
  guessDistance,
  guessPlace,
  guessPotSums,
  radiusVerdict,
  type GuessJoin,
  type GuessPlace,
  type GuessSums,
  type RadiusVerdict,
} from "./pot-guess";
export {
  FIRST_BRACKET,
  guessCandidates,
  guessPassBound,
  guessPassRadii,
  moveBracket,
  type GuessBracket,
  type GuessCandidates,
} from "./pot-guess-pass";
export {
  guessCountMinOf,
  guessCounting,
  guessEntryWeighted,
  rightGuessRadius,
  type GuessStake,
} from "./pot-guess-radius";
export { potEstimateBps, type JoinedAnswer } from "./pot-estimate";
export { guessEstimateBps } from "./pot-guess-estimate";
export { booksOf } from "./pot-books";
export { potSitsOnOneAnswer, potStanding, potStandingRow, type PotStandingRow } from "./pot-pays";
export {
  potBookedOut,
  potKept,
  potOpenerReturn,
  potOpeningReturn,
  potOwed,
  potPrizeParts,
  potShareReserved,
  potSponsorReturn,
  potVaultHeld,
  type PotKept,
  type PotOwed,
} from "./pot-owed";
export {
  booksEqualBookedIn,
  checkPotSnapshot,
  potHeld,
  potNeedsTally,
  potTake,
  prizesBrot,
  prizesPot,
  type Held,
  type PotTaken,
} from "./pot-take";
export { checkPotParts, checkWinners } from "./pot-parts";
export { guessSnapshotMode } from "./pot-guess-mode";
export { potRelabelAllowed, potVoidClass } from "./pot-void";
export { apportion, lateVoucher, voucherOnTime, type Back, type Parts, type VoucherEntry } from "./voucher-split";
export {
  MIN_PRICE_EXPONENT,
  MAX_PRICE_EXPONENT,
  openingPaidLamports,
  splitOpening,
  usdLamportsFloor,
  type OpeningSplit,
} from "./opening";
export {
  creatorShare,
  distributable,
  estimateReturnBps,
  oneSidedRefund,
  splitPayout,
  type CreatorShare,
  type JoinedPot,
  type OneSidedRefund,
} from "./payout";
export { BPS_DENOMINATOR, bpsCeil, bpsFloor, bpsFloorWide, divCeil, divFloor, mulDivFloor } from "./rounding";
export {
  checkDuration,
  closeBefore,
  DEFAULT_SCHEDULE,
  entriesCloseAt,
  reviewWindowSecs,
  seederUntil,
  type Schedule,
} from "./schedule";
export { deadlineOnGrid, questionKey, type Question } from "./question";
export { brotPartReturns, prizeReturn, splitPrize, sponsorPrizeReturnOf, type PrizeParts } from "./prize";
export { sha256 } from "./sha256";
export {
  claimable,
  entryPayout,
  planCredit,
  splitLate,
  type Credit,
  type EntryAmounts,
  type EntryPayout,
  type JoinTime,
  type PotRule,
} from "./settle";
export { snapshot, splitIsViable, type Snapshot, type SnapshotInput, type Verdict } from "./snapshot";
export { shownReturnBps, splitsIfWins } from "./shown";
export {
  entryTurbo,
  turboOf,
  turboOfEntry,
  turboOwed,
  turboReturnEstimate,
  turboSidesOf,
  turboSnapshot,
  turboSurcharge,
  type EntryTurbo,
  type TurboPools,
  type TurboSnapshot,
} from "./turbo";
export {
  AUTOMATIC_VOIDS,
  amountsOf,
  creatorShareStatus,
  entryIfFinalized,
  entryOwed,
  noEntryEver,
  potRuleOf,
  prizeReturnOf,
  snapshotOf,
  storedVerdict,
  type CreatorShareStatus,
} from "./stored";
export { keptOpeningReturn, voidClassOf, voidReturn, type OpenerReturn, type VoidClass } from "./void";
// Sprint 45 (P-1): a void's class read with the campaign, P-1's byte included.
export {
  campaignVoidClass,
  isPythFailure,
  priceFailureHouse,
  relabelRefused,
  PRICE_FAILURE_HOUSE_OFFSET,
  type VoidClassInput,
} from "./campaign-void";
export { splitShare, usdcUsdMicros, usdUnits, type ShareSplit } from "./usdc";
export {
  comboOf,
  comboWins,
  FORNADA_COMBOS,
  fornadaSettle,
  fornadaSettlementOf,
  legsMask,
  ticketEligible,
  ticketOwed,
  ticketPayout,
  winningStake,
  type FornadaSettleInput,
  type FornadaSettlement,
} from "./fornada";
export { I128_MAX, I128_MIN, I64_MAX, I64_MIN, U128_MAX, U64_MAX } from "./integers";
