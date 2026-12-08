/**
 * Purpose: the rows of the question matrix (Sprint 56, lane qp, fix round), part five: the rows the fix round runs on captured mainnet bytes
 *          (the price touch in both directions and the gold window, the closing price, the DBC curves, the vault and basket counters) and
 *          the ones that cannot run, each with its exact reason.
 * Version: 0.1.1 (Sprint 58, the train: the row of run `tl`)
 * Sprint:  56 (lane qp, fix round); 58
 */
import type { Row } from "./matrix";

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
  touch(
    "15",
    "USDE rises 2% in a week",
    "above; mainnet feed list only (`--binary mainnet`)",
    "pyth-btc-usd-mainnet (mainnet) under USDE's id",
    "no capture of USDE",
  ),
  touch(
    "16",
    "TRUMP rises 2% in a week",
    "above; mainnet feed list only (`--binary mainnet`)",
    "pyth-btc-usd-mainnet (mainnet) under TRUMP's id",
    "no capture of TRUMP",
  ),
  touch(
    "17",
    "HYPE rises 2% in a week",
    "above; mainnet feed list only (`--binary mainnet`)",
    "pyth-btc-usd-mainnet (mainnet) under HYPE's id",
    "no capture of HYPE",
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
  row(
    "r3",
    "role keys never join (rule 3, 6403 to 6408)",
    "rule 3",
    "the config's keys",
    "no third-party bytes: a price campaign on BTC's mainnet capture, three house legs for the Fornada's ticket (SOL)",
    "yes: rule 3 is compiled into every build (Sprint 57)",
    "role-keys.test.ts, role-keys-fornada.test.ts",
    "the admin, a pending admin, two team keys, the credits authority, the house opener and the voucher authority are each refused a user join (and, in SOL, a Fornada ticket) with their own code and nothing moved; a plain wallet and the fee recipient (not refused, [FD 2026-12-05]) join; settles nothing, so the summary counts it as `refusal checked`",
  ),
  row(
    "tl",
    "a team key that holds an entry judges nothing (the lock, 6411)",
    "team lock",
    "the config's team",
    "no third-party bytes: a price campaign on SOL's mainnet capture, the sponsored account edited to reach the target",
    "yes: the lock is compiled into every build (Sprint 58; it moved the mainnet build)",
    "team-lock.test.ts, team-lock-shape.test.ts",
    "a wallet joins YES and is then named to the team (`admin_set_team`): its confirm, void and contest (stage 1) are each refused with `TeamKeyHoldsEntry`, bytes unchanged; another team key confirms; every wallet paid to the unit; settles, so it counts as passed [FD 2026-12-06]",
  ),
];
