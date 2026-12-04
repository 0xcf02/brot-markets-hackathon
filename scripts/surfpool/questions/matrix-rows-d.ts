/**
 * Purpose: the rows of the question matrix (Sprint 56, lane qp), part four: the questions today's kinds carry and the runs left out with
 *          their reasons.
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

export const ROWS_D: Row[] = [
  today(
    "4",
    "SOL rises 2% in a week",
    "kind 0",
    "Pyth price (a YES proof)",
    "pyth-sol-usd-mainnet (mainnet)",
    "yes: kind 0 is in the mainnet build",
    "stands for 4, 5, 8 to 14 and 15 to 17 (the same reader on another feed and target)",
    "open-campaign-kinds.test.ts, readers-price.test.ts",
  ),
  today(
    "19",
    "a mint burns to half its supply",
    "kind 1",
    "SPL mint supply",
    "mint-wif (mainnet)",
    "yes: kind 1 is in the mainnet build",
    "stands for 19",
    "open-campaign-kinds.test.ts",
  ),
  today(
    "20",
    "a DAMM v2 pool's locked liquidity rises 2%",
    "kind 2",
    "DAMM v2 locked liquidity",
    "damm-ft8fd9 (mainnet)",
    "yes: kind 2 is in the mainnet build",
    "stands for 20",
    "open-campaign-kinds.test.ts",
  ),
  today(
    "21",
    "a stake pool holds N in epoch E",
    "kind 3",
    "SPL stake pool total",
    "stakepool-jitosol (mainnet; the pool's update of E is a write)",
    "yes: kind 3 is in the mainnet build",
    "stands for 21 and 22",
    "readers-epoch.test.ts",
  ),
  today(
    "23",
    "a validator reaches N stake in epoch E",
    "kind 4",
    "vote account + epoch stake",
    "vote-mainnet-top (mainnet)",
    "yes, off until a devnet YES is recorded (kinds_enabled)",
    "NOT RUN on Surfpool (epoch stake reads 0): Mollusk, programs/brot-markets/tests/stake_at_least_mollusk.rs",
    "stake_at_least_mollusk.rs",
  ),
  today(
    "24",
    "a DBC curve graduates by Friday",
    "kind 5",
    "DBC pool",
    "dbc-pool-stage0..3 (mainnet)",
    "yes, audit scope (switch off)",
    "NOT RUN in this pass: the kind-5 and kind-14 curves need the captured config and a launch edited into the pool; the fork run scripts/surfpool/dbc-graduation.ts covers kind 5",
    "readers-dbc.test.ts",
  ),
  today(
    "18",
    "a token's average in a CPMM pool",
    "kind 7",
    "Raydium CPMM pool record",
    "pool-cpmm-sol-active (mainnet)",
    "yes in the binary; opening refused until its audit (bit 7)",
    "NOT RUN in this pass: the pool window needs its record ring walked by the keeper over days",
    "readers-pool.test.ts",
  ),
  today(
    "6",
    "SOL closes Friday at or above N",
    "kind 8",
    "Pyth price at close",
    "pyth-sol-usd-mainnet (mainnet)",
    "no: refused by the mainnet build (`PRICE_AT_CLOSE_OPENS`)",
    "NOT RUN in this pass: the close proof needs the previous aggregate's minute pair",
    "readers-price.test.ts",
  ),
  house(
    "34",
    "a pepper_curve token graduates",
    "kind 15",
    "pepper curve",
    "house-pepper-curve-devnet-a (DEVNET bytes only)",
    "NOT RUN: only devnet accounts carry it (founder's order of 2026-12-04)",
  ),
  house(
    "40",
    "a Kamino reserve earns N",
    "kind 16",
    "Kamino reserve",
    "house-kamino-reserve-mainnet",
    "NOT RUN: kind 16 does not open (its counter falls on redemption); 65 and 78 likewise (source 10)",
  ),
  house(
    "35",
    "a house DBC curve graduates in 24 hours",
    "kind 14",
    "DBC pool",
    "dbc-pool-stage0 + dbc-config-85sol (mainnet)",
    "NOT RUN in this pass: with 68, 87, 91, 92 and 95 (the DBC stamp pots) it needs the config edited and graduations stamped; the LiteSVM references are questions-pools.test.ts and questions-new-stamps.test.ts",
  ),
];
