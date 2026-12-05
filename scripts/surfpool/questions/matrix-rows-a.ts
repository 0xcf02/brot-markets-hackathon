/**
 * Purpose: the rows of the question matrix (Sprint 56, lane qp), part one: see ./matrix.ts for what each column says.
 * Version: 0.2.0
 * Sprint:  56 (lane qp, Part A)
 */
import type { Row } from "./matrix";

const NO_QF = "no: `question-formats` (refused by `mainnet` at compile time)";
const PRICE = "pyth-{btc,eth,sol}-usd-mainnet (mainnet)";

export const ROWS_A: Row[] = [
  {
    q: "50",
    name: "devnet reaches slot N before a date",
    on: "kind 9",
    source: "Clock sysvar",
    bytes: "surfnet's own Clock (no capture)",
    mainnet: NO_QF,
    reference: "questions-clock.test.ts",
    part: "A",
  },
  {
    q: "51",
    name: "epoch N starts before a date",
    on: "kind 9",
    source: "EpochSchedule + Clock",
    bytes: "surfnet's own sysvars; Clock.epoch_start_timestamp is 0 on Surfpool 1.5.0",
    mainnet: NO_QF,
    reference: "questions-clock.test.ts",
    part: "A",
  },
  {
    q: "52",
    name: "a validator passes 3% of the stake",
    on: "kind 10",
    source: "vote account + epoch stake",
    bytes: "vote-mainnet-top (mainnet), on Mollusk",
    mainnet: NO_QF,
    reference: "questions-stake-share.test.ts, Mollusk",
    part: "B",
  },
  {
    q: "53",
    name: "SOL rises more than ETH over a week",
    on: "kind 19, F3",
    source: "Pyth prices (K8 proofs)",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-cake-price.test.ts",
    part: "A",
  },
  {
    q: "54",
    name: "BONK rises more than WIF",
    on: "kind 19, F3",
    source: "Pyth prices",
    bytes: "pyth-{bonk,wif}-usd-mainnet, on the host (values_cake_bounds.rs); the surfnet runs the refusal",
    mainnet: NO_QF,
    reference: "questions-cake-guards.test.ts",
    part: "A",
  },
  {
    q: "55",
    name: "whose stake pool's yield grows more",
    on: "kind 19, F3",
    source: "stake pools",
    bytes: "stakepool-{jitosol,bsol} (mainnet)",
    mainnet: NO_QF,
    reference: "questions-cake-pools.test.ts",
    part: "A",
  },
  {
    q: "63",
    name: "which rises most this week",
    on: "pot F4",
    source: "Pyth prices",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-pot-cycle.test.ts",
    part: "A",
  },
  {
    q: "71",
    name: "where SOL closes on a date, in ranges",
    on: "pot F5",
    source: "Pyth price level",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-pot-ranges.test.ts",
    part: "A",
  },
  {
    q: "76",
    name: "a devnet epoch's average slot time",
    on: "pot F5",
    source: "Clock",
    bytes: "surfnet's own Clock; epoch_start_timestamp is 0 on Surfpool 1.5.0",
    mainnet: NO_QF,
    reference: "questions-pot-clock.test.ts",
    part: "A",
  },
  {
    q: "79",
    name: "guess SOL's close",
    on: "pot F7",
    source: "Pyth price",
    bytes: PRICE,
    mainnet: NO_QF,
    reference: "questions-guess.test.ts",
    part: "A",
  },
];
