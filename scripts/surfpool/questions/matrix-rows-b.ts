/**
 * Purpose: the rows of the question matrix (Sprint 56, lane qp), part two: see ./matrix.ts for what each column says.
 * Version: 0.2.0
 * Sprint:  56 (lane qp, Part A)
 */
import type { Row } from "./matrix";

const NO_QF = "no: `question-formats` (refused by `mainnet` at compile time)";
const PRICE = "pyth-{btc,eth,sol}-usd-mainnet (mainnet)";

export const ROWS_B: Row[] = [
  {
    q: "85",
    name: "SOL reaches a price before BTC",
    on: "pot F8",
    source: "Pyth prices (touch proofs)",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-race.test.ts",
    part: "A",
  },
  {
    q: "86",
    name: "which rises 10% first",
    on: "pot F8",
    source: "Pyth prices (touch proofs)",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-race.test.ts",
    part: "A",
  },
  {
    q: "90",
    name: "in which period devnet passes slot N",
    on: "pot F9",
    source: "Clock",
    bytes: "surfnet's own Clock",
    mainnet: NO_QF,
    reference: "questions-when.test.ts",
    part: "A",
  },
  {
    q: "93",
    name: "which day epoch N starts",
    on: "pot F9",
    source: "Clock",
    bytes: "surfnet's own Clock; epoch_start_timestamp is 0 on Surfpool 1.5.0",
    mainnet: NO_QF,
    reference: "questions-when-epoch.test.ts",
    part: "A",
  },
  {
    q: "97",
    name: "how many end higher",
    on: "pot F10",
    source: "Pyth prices",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-new-formats.test.ts",
    part: "A",
  },
  {
    q: "98",
    name: "the order of the changes",
    on: "pot F11",
    source: "Pyth prices",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-new-formats.test.ts",
    part: "A",
  },
  {
    q: "107",
    name: "program A collects more fees than B",
    on: "kind 19, R3",
    source: "LedgerRules + poster",
    bytes: "none captured; the poster writes",
    mainnet: "no: `ledger-post` (compiled out of mainnet)",
    reference: "questions-ledger*.test.ts",
    part: "B",
  },
  {
    q: "108",
    name: "program A burns the most fees",
    on: "kind 19, R3",
    source: "LedgerRules + poster",
    bytes: "none captured",
    mainnet: "no: `ledger-post`",
    reference: "questions-ledger*.test.ts",
    part: "B",
  },
  {
    q: "112",
    name: "burned fees over or under N",
    on: "kind 19, R3",
    source: "LedgerRules + poster",
    bytes: "none captured",
    mainnet: "no: `ledger-post`",
    reference: "questions-ledger*.test.ts",
    part: "B",
  },
  {
    q: "121",
    name: "successful non-vote transactions at least N",
    on: "kind 19, R3",
    source: "LedgerRules + poster",
    bytes: "none captured",
    mainnet: "no: `ledger-post`",
    reference: "questions-ledger*.test.ts",
    part: "B",
  },
];
