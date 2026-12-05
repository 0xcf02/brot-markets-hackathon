/**
 * Purpose: `@brot/sdk/read`, the read half of the SDK: addresses, constants, codecs, the money math,
 *          events and their decoder, public state, the creation checks, the opening quote, recheck
 *          and the error messages. It never builds or signs a transaction: the indexer and the relay
 *          import only this half, and a dependency-cruiser rule keeps it from importing `tx`.
 * Version: 0.1.8 (Sprint 54: kinds 11, 13 and 14 and a house demonstration's operators; 0.1.7, Sprint 46: the Clock, the stake share, the formats gate; 0.1.6, Sprint 45: the feeds' hours,
 *          ./feed-hours.ts; 0.1.5, Sprint 44: the question expansion's accounts,
 *          PDAs, numbers, the per-cluster list and the catalogue, and, on `main`, RPC round 3: the call count,
 *          ./rpc-calls.ts; 0.1.4, bug #10: the RPC transport that writes bigints as plain numbers, ./plain-integers.ts; 0.1.3, Sprint 29:
 *          USDC's and the co-creator's constants, ./constants-v1.ts; 0.1.2, Sprint 26: an added prize's quote and check;
 *          0.1.1, Sprint 27: a join's USD value, ./chain/entry-price.ts)
 * Sprint:  05 (SDK); 26; 27; 29; bug #10 (2026-11-17); RPC round 3 (2026-11-23); 54
 *
 * Framework-free: no React, Next.js, Node built-in or DOM API (proposal 3.2), so the same code runs
 * in the site, the services, the scripts, the tests and the Android app.
 */
export * from "./constants";
export * from "./constants-v1";
export * from "./pdas";
export * from "./feeds";
export * from "./bytes";
export * from "./errors";
export * from "./events";
export * from "./decoder";
export * from "./math";
export * from "./accounts";
export * from "./chain/price-update";
export * from "./chain/price-rules";
export * from "./chain/entry-price";
export * from "./quote";
export * from "./chain/accounts";
export * from "./chain/checkin-mirror";
export * from "./chain/dbc";
export * from "./chain/pool-price";
export * from "./chain/pool-window";
export * from "./validate/pool-price";
export * from "./chain/token-symbol";
export * from "./chain/token-mint";
export * from "./chain/epoch";
export * from "./chain/token-account";
export * from "./validate/open-campaign";
export { measuredByEpoch, openingKind } from "./validate/open-rules";
export { chargeUnits, minEntryUnits, openingCurrency, type OpenArgsV1 } from "./validate/open-v1";
export { rowOf } from "./validate/rows";
export * from "./rpc";
export * from "./rpc-calls";
export * from "./plain-integers";
export * from "./knowable";
export * from "./view";
export * from "./recheck";
export * from "./format";
export * from "./validate/join";
export { isR3Campaign, posterCannotJoin } from "./validate/demo-join";
export * from "./program-data";
export * from "./points";
export * from "./points-now";
export * from "./referral";
export * from "./sealed-fee";
export * from "./sealed-quote";
export * from "./validate/sealed-entry";
export * from "./prize-quote";
export * from "./validate/sponsor-prize";
export * from "./tx-version";
export * from "./resolved-event";
// Sprint 44: the question expansion's accounts, PDAs and numbers, and the per-cluster list (section 12).
export * from "./accounts-questions";
export * from "./pdas-questions";
export * from "./questions-constants";
export * from "./clusters";
// Sprint 57 (A4): what a service reads, split from what a build offers.
export * from "./clusters-read";
export * from "./catalogue";
// Sprint 45 (P-1c): each listed feed's hours per cluster and the weekday windows.
export * from "./feed-hours";
// Sprint 46: kinds 9 and 10, the Clock and the stake share, and the formats section's gate at opening.
export * from "./chain/clock";
export * from "./chain/vote-share";
export * from "./formats";
export * from "./knowable-questions";
export * from "./validate/kinds-questions";
// Sprint 54: kinds 11 to 15, 17 and 18, the pool, curve, vault and hub counters (their readers, rows and join locks) and a house
// demonstration's operator keys at a join (kinds 9 to 18).
export * from "./chain/pool-counters";
export * from "./chain/house-readers";
export * from "./chain/counters";
export * from "./chain/dbc-window";
export * from "./validate/kinds-pools";
export * from "./knowable-pools";
export * from "./demo-operators";
// Sprint 47: kind 19's Cake, as the program reads it (its lock, its result, its marks, a demonstration's operators).
export * from "./cake";
export * from "./cake-judge";
export * from "./cake-key";
export * from "./cake-names";
export * from "./validate/cake-create";
export {
  cakeAsksCounters,
  checkCounterFields,
  checkCounterShape,
  counterBaselineBits,
  counterSubjectsAtBirth,
} from "./validate/cake-counters";
export { checkPotShapeCounters, potAsksCounters, potOnCounters } from "./validate/pot-shape-counters";
export * from "./validate/cake-opening";
// Sprint 55: R3, Brot's count of the ledger (its rules and constants, its Cake's shape and birth, its result, its post's checks and arguments).
export * from "./ledger";
export * from "./ledger-outcome";
export * from "./ledger-post";
export * from "./validate/ledger-post";
export { cakeAsksLedger, checkLedgerFields, checkLedgerShape, ledgerSubjectsAtBirth } from "./validate/cake-ledger";
export { ledgerCakeVerdict } from "./math/ledger-verdict";
export { storedContentHash } from "./validate/cake-open";
// Sprint 49: the pot (its public state from chain time, its question key, the rules of its opening and its join).
export * from "./pot-view";
export * from "./pot-ask";
export * from "./pot-key";
export * from "./pot-answers";
export * from "./validate/pot-open";
export * from "./validate/pot-join";
export { checkPotFields, checkPotShape, potPairLimits, POT_MIN_ANSWERS } from "./validate/pot-shape";
// Sprint 51: a race, when, how many and a ranking (their shape, their births, their results).
export { isNewPotFormat, newPairLimits, newAnswersFor } from "./validate/pot-shape-new";
export { checkGuessShape, isGuessAsk } from "./validate/pot-shape-guess";
export { GUESS_MAX_POINTS, guessPoints, onGuessGrid, type GuessGrid } from "./validate/pot-guess-grid";
export { isAbsoluteRace, raceTargets } from "./validate/pot-birth-new";
export { firstTouchMinute } from "./first-minute";
export {
  clockLockReached,
  isPriceRace,
  lateFrom,
  raceJoinAccounts,
  targetPrice,
  whenClockReached,
} from "./validate/pot-join-race";
export * from "./math/pot-verdicts";
export { countRangeName, instantText, periodNames, periodsAreDays } from "./pot-answers-new";
