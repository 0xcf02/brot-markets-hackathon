/**
 * Purpose: the rows of the question matrix (Sprint 56, lane qp, fix round), part five: the rows the fix round runs on captured mainnet bytes
 *          (the price touch in both directions and the gold window, the closing price, the DBC curves, the vault and basket counters) and
 *          the ones that cannot run, each with its exact reason.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import type { Row } from "./matrix";

const NO_QF = "no: `question-formats` (refused by `mainnet` at compile time)";
const YES0 = "yes: kind 0 is in the mainnet build";
const row = (
  q: string,
  name: string,
  on: string,
  source: string,
  bytes: string,
  mainnet: string,
  reference: string,
  note?: string,
): Row => ({
  ...{ q, name, on, source, bytes, mainnet, reference, part: "B", note },
});
const touch = (q: string, name: string, feed: string, bytes: string, note?: string) =>
  row(
    q,
    name,
    "kind 0",
    "Pyth price (a YES proof)",
    bytes,
    YES0,
    "readers-price.test.ts",
    `${feed}${note ? `; ${note}` : ""}`,
  );
const house = (q: string, name: string, on: string, source: string, bytes: string, note: string, reference: string) =>
  row(q, name, on, source, bytes, NO_QF, reference, note);
const NOT_BUILT = "NOT RUN: not built in the program (QUESTION-FORMATS-SPEC 7.9); nothing to run";
const DBC =
  "dbc-pool-stage0 (+ dbc-config-85sol) (mainnet), the stage and the stamp written as Meteora's swap writes them";

export const ROWS_E: Row[] = [
  touch("1", "BTC rises 2% in a week", "above", "pyth-btc-usd-mainnet (mainnet)"),
  touch("2", "ETH falls 2% in a week", "FALLS (direction Below)", "pyth-eth-usd-mainnet (mainnet)"),
  touch("3", "WIF falls 10% in a week", "FALLS (direction Below), the wider move", "pyth-wif-usd-mainnet (mainnet)"),
  touch(
    "9",
    "gold rises 2% on a weekday",
    "XAU/USD wears BTC's mainnet bytes under its own feed id (no capture of it); P-1c: opened and due Mon-Fri 00:00 to 20:00 UTC, the run opens on a Wednesday, a deadline at 20:00 is `OutsideMarketWindow`",
    "pyth-btc-usd-mainnet (mainnet) under XAU/USD's id",
  ),
  touch(
    "9s",
    "gold on a Saturday",
    "the Saturday opening is refused `OutsideMarketWindow` (run `9s`)",
    "pyth-btc-usd-mainnet (mainnet) under XAU/USD's id",
  ),
  touch("10", "BONK rises 2% in a week", "above", "pyth-bonk-usd-mainnet (mainnet)"),
  touch(
    "11",
    "PUMP rises 2% in a week",
    "above",
    "pyth-btc-usd-mainnet (mainnet) under PUMP's id",
    "no capture of PUMP",
  ),
  touch(
    "12",
    "FARTCOIN falls 2% in a week",
    "FALLS (direction Below)",
    "pyth-btc-usd-mainnet (mainnet) under FARTCOIN's id",
    "no capture of FARTCOIN",
  ),
  touch("13", "JUP rises 2% in a week", "above", "pyth-btc-usd-mainnet (mainnet) under JUP's id", "no capture of JUP"),
  touch(
    "14",
    "JITOSOL rises 2% in a week",
    "above",
    "pyth-btc-usd-mainnet (mainnet) under JITOSOL's id",
    "no capture of its price feed",
  ),
  row(
    "75",
    "the JitoSOL pool holds at least N SOL at epoch E",
    "kind 3",
    "SPL stake pool total",
    "stakepool-jitosol (mainnet; the pool's update of E is a write)",
    "yes: kind 3 is in the mainnet build",
    "readers-epoch.test.ts",
    "the same run as 21 under its own number: a deposit moves the pool",
  ),
  row(
    "6",
    "SOL closes Friday at or above N",
    "kind 8",
    "Pyth price at close",
    "pyth-sol-usd-mainnet (mainnet)",
    "no: refused by the mainnet build (`PRICE_AT_CLOSE_OPENS`)",
    "readers-close.test.ts",
    "the first update at or after the deadline (its previous aggregate before it) decides",
  ),
  row(
    "7",
    "BTC closes the next hour above its opening price",
    "kind 8",
    "Pyth price at close",
    "pyth-btc-usd-mainnet (mainnet)",
    "no: refused by the mainnet build (`PRICE_AT_CLOSE_OPENS`)",
    "readers-close.test.ts",
    "the target is the price at opening (up or down)",
  ),
  row(
    "24",
    "a DBC curve graduates by Friday",
    "kind 5",
    "DBC pool",
    DBC,
    "yes, audit scope (switch off)",
    "readers-dbc.test.ts",
    "the house's free opening with the config as the tenth account; the target is the config's 85 SOL threshold",
  ),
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
  house(
    "73",
    "ranges on a house pool's fees",
    "pot F5",
    "counters",
    "-",
    `${NOT_BUILT}: F5 on counters needs the counters read at every join`,
    "questions-counters-pots.test.ts",
  ),
  house(
    "88",
    "a house race between two DAMM v2 pools' counters",
    "pot F8",
    "counters",
    "-",
    `${NOT_BUILT}: F8 on counters needs the counters read at every join, to lock the pot at a crossing`,
    "-",
  ),
  house(
    "92",
    "how long a house DBC curve takes to graduate",
    "pot F9",
    "DBC graduation stamps",
    "-",
    `${NOT_BUILT}: a reader change of the stamp's interval`,
    "-",
  ),
  house(
    "96",
    "which house pool earns most, by a ten-pool race",
    "pot F10",
    "counters",
    "-",
    `${NOT_BUILT}: the ten-pool pot`,
    "-",
  ),
];
