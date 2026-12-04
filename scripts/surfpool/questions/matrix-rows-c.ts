/**
 * Purpose: the rows of the question matrix (Sprint 56, lane qp), part three: the house demonstrations and the questions today's kinds
 *          carry, each run standing for the questions its note names, and the ones not run with the reason.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part B)
 */
import type { Row } from "./matrix";

const NO_QF = "no: `question-formats` (refused by `mainnet` at compile time)";
const house = (q: string, name: string, on: string, source: string, bytes: string, note: string): Row => ({
  ...{ q, name, on, source, bytes, mainnet: NO_QF, part: "B", note },
  reference: "questions-pools.test.ts",
});
const today = (
  q: string,
  name: string,
  on: string,
  source: string,
  bytes: string,
  mainnet: string,
  note: string,
  reference: string,
): Row => ({
  ...{ q, name, on, source, bytes, mainnet, reference, part: "B", note },
});

export const ROWS_C: Row[] = [
  house(
    "26",
    "a house DAMM v2 pool reaches N in protocol fees",
    "kind 11",
    "DAMM v2 counter",
    "damm-sol-usdc (mainnet)",
    "stands for 26 and 27 (the same reader, a target from the opening)",
  ),
  house(
    "31",
    "a house AMM pool locks N LP",
    "kind 12",
    "Meteora AMM v1 locked LP",
    "house-amm-pool-mainnet (mainnet)",
    "stands for 31",
  ),
  house(
    "28",
    "a house CLMM pool collects N in fees",
    "kind 13",
    "CLMM counter",
    "pool-clmm-sol-usdc (mainnet bytes, re-owned to the devnet CLMM program id the devnet build accepts)",
    "stands for 28",
  ),
  house(
    "41",
    "a house Kamino vault earns N in performance fees",
    "kind 17",
    "Kamino vault counter",
    "house-kamino-vault-mainnet-a (mainnet; its fee rate and counter edited, as the reader's tests do)",
    "stands for 41",
  ),
  house(
    "49",
    "a house buyback burns N",
    "kind 18",
    "hub burn state",
    "house-hub-burnstate-mainnet (mainnet)",
    "stands for 49",
  ),
  {
    ...house(
      "56",
      "a house duel of two DAMM v2 pools",
      "kind 19, F3",
      "DAMM v2 counters",
      "damm-sol-usdc (mainnet) at fresh addresses",
      "two DAMM v2 pools; 61 (vaults) and 62 (DAMM v2 against CLMM) run as their own rows",
    ),
    reference: "questions-counters.test.ts",
  },
  {
    ...house(
      "67",
      "which of four house DAMM v2 pools earns most",
      "pot F4",
      "DAMM v2 counters",
      "damm-sol-usdc (mainnet) at fresh addresses",
      "four DAMM v2 pools; 70 (five vaults) runs as its own row; 96 is not built (QUESTION-FORMATS-SPEC 7.9)",
    ),
    reference: "questions-counters-pots.test.ts",
  },
  {
    ...house(
      "100",
      "the order of three house DAMM v2 pools",
      "pot F11",
      "DAMM v2 counters",
      "damm-sol-usdc (mainnet) at fresh addresses",
      "stands for 100",
    ),
    reference: "questions-counters-pots.test.ts",
  },
  {
    ...house(
      "81",
      "guess a house DAMM v2 pool's fees",
      "pot F7",
      "DAMM v2 counter",
      "damm-sol-usdc (mainnet) at fresh addresses",
      "one DAMM v2 pool; 73 (ranges on a counter) is not built (QUESTION-FORMATS-SPEC 7.9)",
    ),
    reference: "questions-counters-pots.test.ts",
  },
];
