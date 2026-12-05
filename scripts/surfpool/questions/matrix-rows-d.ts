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
    "SOL, above (kind 0). 1, 2, 3, 9, 10, 11, 12, 13 and 14 run on their own feeds (q-touch.ts); 5 and 8 are this row twice or three times over (several campaigns of one shape); 15 to 17 (USDE, TRUMP, HYPE) are on the mainnet feed list only and run on the mainnet binary (`--binary mainnet`) under BTC's bytes with their own ids",
    "open-campaign-kinds.test.ts, readers-price.test.ts",
  ),
  today(
    "19",
    "a mint burns to half its supply",
    "kind 1",
    "SPL mint supply",
    "mint-wif (mainnet)",
    "yes: kind 1 is in the mainnet build",
    "kind 1 on WIF's mint",
    "open-campaign-kinds.test.ts",
  ),
  today(
    "20",
    "a DAMM v2 pool's locked liquidity rises 2%",
    "kind 2",
    "DAMM v2 locked liquidity",
    "damm-ft8fd9 (mainnet)",
    "yes: kind 2 is in the mainnet build",
    "kind 2 on the captured pool",
    "open-campaign-kinds.test.ts",
  ),
  today(
    "21",
    "a stake pool holds N in epoch E",
    "kind 3",
    "SPL stake pool total",
    "stakepool-jitosol (mainnet; the pool's update of E is a write)",
    "yes: kind 3 is in the mainnet build",
    "21 and 75 (JitoSOL pool, mainnet bytes); 22 is a devnet pool (devnet-only bytes): not run, by the founder's order",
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
    "18",
    "a token's average in a CPMM pool",
    "kind 7",
    "Raydium CPMM pool record",
    "pool-cpmm-sol-active (mainnet)",
    "yes: kind 7, instructions 51 and 52 and `PoolWindow` are in the binary; it opens only once the admin switches bit 7 on (its audit)",
    "the mainnet binary runs it too (`--binary mainnet`), the admin switching bit 7 on; the captured pool, record, mint and vaults at their own addresses, the window copied by `track_pool_window` in passes of the run's own ring (one entry every 120 s) by a wallet that pays its rent; SOL: YES by the median at the target itself, a stage 1 contest re-read by the window; USDC: NO a unit below it, the 12-hour window crossed; `close_pool_window` returns the rent to the wallet that tracked it",
    "readers-pool.test.ts",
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
];
