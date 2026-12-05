/**
 * Purpose: the rows of the question matrix (Sprint 56, lane qp, fix round), part six: the house's curves and counters (the DBC campaigns and stamp pots, the
 *          vault and basket counters), each on captured mainnet bytes.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import type { Row } from "./matrix";

const NO_QF = "no: `question-formats` (refused by `mainnet` at compile time)";
const DBC =
  "dbc-pool-stage0 (+ dbc-config-85sol) (mainnet), the stage and the stamp written as Meteora's swap writes them";
const house = (
  ...[q, name, on, source, bytes, note, reference]: [string, string, string, string, string, string, string]
): Row => ({ ...{ q, name, on, source, bytes, note, reference, mainnet: NO_QF, part: "B" } });

export const ROWS_G: Row[] = [
  house(
    "35",
    "a house DBC curve graduates within three days of its launch",
    "kind 14",
    "DBC pool",
    `${DBC}; the activation point and the config's activation type edited to a timed launch`,
    "the deadline is the window's end to the second",
    "questions-pools.test.ts",
  ),
  house(
    "61",
    "a house Kamino vault's performance fees grow more than another's",
    "kind 19, F3",
    "Kamino vault counters",
    "house-kamino-vault-mainnet-a (mainnet) at fresh addresses, its fee rate and counter edited",
    "a vault that charges no performance fee never moves its counter, so the rate is edited as the reader's own tests do",
    "questions-counters-vaults.test.ts",
  ),
  house(
    "62",
    "a house DAMM v2 pool's fees grow more than a CLMM pool's",
    "kind 19, F3",
    "DAMM v2 and CLMM counters",
    "damm-sol-usdc and pool-clmm-sol-usdc (mainnet; the CLMM pool re-owned to the devnet CLMM id)",
    "the CLMM's own program id is the one the devnet build accepts: the basket's R2 record is the LiteSVM test's",
    "questions-counters.test.ts",
  ),
  house(
    "70",
    "which of five house Kamino vaults earns most",
    "pot F4",
    "Kamino vault counters",
    "house-kamino-vault-mainnet-a (mainnet) at fresh addresses",
    "a tie at the greatest growth: both win",
    "questions-counters-vaults.test.ts",
  ),
  house(
    "68",
    "which of five house DBC curves graduates first",
    "pot F4",
    "DBC graduation stamps",
    DBC,
    "the earliest stamp wins, none is the last answer",
    "questions-pot-dbc.test.ts",
  ),
  house(
    "87",
    "which of two house DBC curves graduates first",
    "pot F8",
    "DBC graduation stamps",
    DBC,
    "the earliest stamp closes the book one review window later",
    "questions-new-stamps.test.ts",
  ),
  house(
    "91",
    "which period a house DBC curve graduates in",
    "pot F9",
    "DBC graduation stamps",
    DBC,
    "the period of the stamp wins",
    "questions-new-stamps.test.ts",
  ),
  house(
    "95",
    "how many of four house DBC curves graduate",
    "pot F10",
    "DBC graduation stamps",
    DBC,
    "two of four stamped: the range 1 to 3",
    "questions-new-stamps.test.ts",
  ),
];
