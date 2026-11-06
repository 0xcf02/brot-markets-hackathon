// Purpose: the Raydium accounts the pool-price kind (`PoolPriceAverage`, Sprint 43) is tested on, for
//          scripts/capture-fixtures.ts: CPMM pools with their price record (ObservationState), vaults, LP mint and
//          base mint (an active SOL pool, a quiet one, a USDC one, one with no burned LP), base mints the opening
//          refuses (a Token-2022 transfer fee, a live freeze authority) and a CLMM pool and record, which share
//          CPMM's discriminators under another owner.
// Version: 0.0.1
// Sprint:  43 (docs/sprints/sprint-43-pool-price-average.md, section 2.3)
//
// Found on 2026-11-06 from Raydium's pool list sorted by liquidity, then read on-chain (section 2.4 of the sprint
// file). No CPMM pool on mainnet had swaps disabled that day (a getProgramAccounts on the status byte returned none),
// so that case is derived in the tests from a captured pool, one bit set, never by editing a .bin.

/** name -> [address, what it is, cluster the bytes come from], as in capture-fixtures.ts. */
export const POOL_FIXTURES: Record<string, [string, string, "mainnet"]> = {
  "pool-cpmm-sol-active": [
    "FJk9sajdc2Q4heRPPu3yLzkmf2ZByZkpiHQLv9e2bn5A",
    "Raydium CPMM PoolState, wSOL / FLOAT: about US$500k, swaps seconds apart, LP 100% burned",
    "mainnet",
  ],
  "pool-cpmm-sol-active-record": [
    "EMunVXua9PdM1zoaj5mJrZBF7Bi4boykVR8oCHm6vWeV",
    "Raydium CPMM ObservationState of pool-cpmm-sol-active: the ring full, no gap over 35 s",
    "mainnet",
  ],
  "pool-cpmm-sol-active-vault0": [
    "2iiPufaSq7r5HAM1xpU7RgDXKLi7mjr3EHa2RT6XZ1YV",
    "token_0_vault (wSOL) of pool-cpmm-sol-active",
    "mainnet",
  ],
  "pool-cpmm-sol-active-vault1": [
    "H5yeZaYgJax2iATAu8WXJMumR5hTTcaqncwZxSdVNqXF",
    "token_1_vault (FLOAT) of pool-cpmm-sol-active",
    "mainnet",
  ],
  "pool-cpmm-sol-active-lp": [
    "ELjRVgM9icb5Gg5pD8fxPZ595htAwJSrv5a16LdLGN4v",
    "LP mint of pool-cpmm-sol-active: its supply below the pool's lp_supply, the burned share",
    "mainnet",
  ],
  "pool-cpmm-sol-active-base": [
    "Bv1a7cEj5aRnJQhMw4kRQqAFesMSd5LwcDnUzq52BMmr",
    "base mint (FLOAT) of pool-cpmm-sol-active",
    "mainnet",
  ],
  "pool-cpmm-sol-quiet": [
    "HKRn6cDo5ACgWYY4N52ScCNzziAMSgS5YaEfwsBu4nu3",
    "Raydium CPMM PoolState, wSOL / EGO: a deep pool with days between swaps",
    "mainnet",
  ],
  "pool-cpmm-sol-quiet-record": [
    "7LyXHmtGTdkrtkCg7i8wMtoByXZo5JiHKZR54YKwbKHA",
    "Raydium CPMM ObservationState of pool-cpmm-sol-quiet: gaps of days, refused by the gap cap",
    "mainnet",
  ],
  "pool-cpmm-sol-quiet-lp": [
    "DNhbH5w4n4g4i1G9xiw1k5t9s9a3Af95uKryyG7MUhdL",
    "LP mint of pool-cpmm-sol-quiet: none burned, all of it locked (pool-cpmm-sol-quiet-lp-locked)",
    "mainnet",
  ],
  "pool-cpmm-sol-quiet-lp-locked": [
    "5m68WuJJHaaxrszGvAJVjjiq64d5A694H92WjH8TWjcX",
    "LP token account holding all of pool-cpmm-sol-quiet's LP, owned by Raydium's lock PDA 3f7GcQ… " +
      '(["lock_cp_authority_seed"] of LockrWmn6K5twhz3y9w1dQERbmgSaRkfnTeTKbpofwE): the page\'s "locked"',
    "mainnet",
  ],
  "pool-cpmm-usdc": [
    "gyYigqG8vdEMkDNTTVL6at2msbHdTDWyb6bccyR238U",
    "Raydium CPMM PoolState, NEAR / USDC: the quote is token_1",
    "mainnet",
  ],
  "pool-cpmm-usdc-record": [
    "Hqq7EdtKpAppyqJh6ADzz7MPBjxYMyyESMdW8eZQLSo8",
    "Raydium CPMM ObservationState of pool-cpmm-usdc",
    "mainnet",
  ],
  "pool-cpmm-usdc-vault0": [
    "HjwLQwmWDxPEHPH4jTVpDb174vPHcGVaB332qiG2FLva",
    "token_0_vault (NEAR) of pool-cpmm-usdc",
    "mainnet",
  ],
  "pool-cpmm-usdc-vault1": [
    "DXcM4a7GwdK3Epi9uNiPhAurn33igYR2FScyPjrxudf9",
    "token_1_vault (USDC) of pool-cpmm-usdc",
    "mainnet",
  ],
  "pool-cpmm-usdc-lp": [
    "ABuX9ddQpXps92PyMxeuWimTeeCyL4WD176P9AZhpxm2",
    "LP mint of pool-cpmm-usdc: none burned",
    "mainnet",
  ],
  "pool-cpmm-sol-unburned": [
    "4WutFjFujupWJm5UUidXouMgUPauXG4sAEjVaYqjrMBW",
    "Raydium CPMM PoolState, wSOL / CAPY: active, no LP burned (the page's flag)",
    "mainnet",
  ],
  "pool-cpmm-sol-unburned-lp": [
    "EgxCJWhdG5A67ys4kW2uPfSa4kKDHVFC1qupjFzg5jDy",
    "LP mint of pool-cpmm-sol-unburned: supply equal to the pool's lp_supply less the 100 locked units",
    "mainnet",
  ],
  "pool-cpmm-t22-meta": [
    "7ZRtFcgfxKcUfdACiWf9abqBs9mVy569VeDLdLxb7Ztx",
    "Raydium CPMM PoolState, wSOL / DHC, a Token-2022 base",
    "mainnet",
  ],
  "pool-mint-t22-meta": [
    "DCHLn5uLCDjPcmyxqeV3EFA1hAT518RR3u7gQe8iUiYQ",
    "Token-2022 mint (DHC) with only MetadataPointer and TokenMetadata, no mint or freeze authority: accepted",
    "mainnet",
  ],
  "pool-mint-t22-fee": [
    "AY2sSqL3wWTfuevCoRBqkvMoawArCunRfpnPzVmuxXoi",
    "Token-2022 mint (SolaDao) with a TransferFeeConfig beside its metadata: refused",
    "mainnet",
  ],
  "pool-mint-freeze": [
    "XYLshjkCk15dWNYrmA8zUUEugejrGMhm69jXzXacYej",
    "classic SPL mint (XYL) with a live freeze authority: refused",
    "mainnet",
  ],
  "pool-clmm-sol-usdc": [
    "3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv",
    "Raydium CLMM PoolState, wSOL / USDC: another owner and size, refused before a byte is read",
    "mainnet",
  ],
  "pool-clmm-sol-usdc-record": [
    "3Y695CuQ8AP4anbwAqiEBeQF9KxqHFr8piEwvw3UePnQ",
    "Raydium CLMM ObservationState of pool-clmm-sol-usdc: CPMM's discriminator under another owner",
    "mainnet",
  ],
};
