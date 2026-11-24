// Purpose: the accounts kind 19's sources read (QUESTION-FORMATS-SPEC 1.0.3 sections 3.2 and 15: every source on real
//          mainnet bytes, and the H sources on devnet bytes too), for scripts/capture-fixtures.ts: the sponsored Pyth
//          accounts of ETH (questions 53), BONK and WIF (54, mainnet only: not offered on devnet, FD 2026-11-24), two
//          live devnet SPL stake pools (55), and a devnet Meteora DBC curve before and after its graduation (VDS).
// Version: 0.1.0
// Sprint:  47 (the Cake and kind 19)
//
// Captured on 2026-11-24 from the public mainnet and devnet RPCs: `bun run scripts/capture-fixtures.ts pyth-eth`,
// `... pyth-bonk`, `... pyth-wif`, `... stakepool-devnet` and `... dbc-pool-devnet`. The devnet pools were the two
// whose `last_update_epoch` was the current epoch (1,216) with more than 10 SOL, among the 273 the stake pool
// program holds there (a `getProgramAccounts` read of the same day); the sponsored addresses are the push oracle's
// PDAs of each feed on shard 0 (`readers/price_update.rs`, `sponsored_account`).

/** name -> [address, what it is, cluster the bytes come from], as in capture-fixtures.ts. */
export const CAKE_FIXTURES: Record<string, [string, string, "mainnet" | "devnet"]> = {
  "pyth-eth-usd-mainnet": ["7odryi4WfoMFHtv2eubdMgP1pqQMmdiXSK1N2tqZ2nRH", "Sponsored ETH/USD, Full", "mainnet"],
  "pyth-eth-usd-devnet": ["7odryi4WfoMFHtv2eubdMgP1pqQMmdiXSK1N2tqZ2nRH", "Sponsored ETH/USD, Full", "devnet"],
  "pyth-bonk-usd-mainnet": ["3nMpgBXnjBSDYupQQEVR7DZM65zkJCdKy1Up7nkqp99w", "Sponsored BONK/USD, Full", "mainnet"],
  "pyth-wif-usd-mainnet": ["9Sn9FVu6WpufA8yZFSRuxYyFgpBrhc5PpTgB3mq2DcsG", "Sponsored WIF/USD, Full", "mainnet"],
  "stakepool-devnet-azfv": [
    "azFVdHtAJN8BX3sbGAYkXvtdjdrT5U6rj9rovvUFos9",
    "A live devnet SPL stake pool, about 1,231 SOL",
    "devnet",
  ],
  "stakepool-devnet-tt3b": [
    "TT3BWSFsMqkbJQ3YTCmmJjCysv2sqStxRgs3wKcuT4P",
    "A live devnet SPL stake pool, about 11 SOL",
    "devnet",
  ],
  "dbc-pool-devnet-graduated": [
    "12K27ufpcZE7KM5jxDbdqyuggc5QeZg6s6fsccXoLb9",
    "A devnet Meteora DBC VirtualPool past its curve",
    "devnet",
  ],
  "dbc-pool-devnet-curve": [
    "11iuqvcUBTL4FrqytcnJVoNgRoEh3mpDK2cLa41BV8n",
    "A devnet Meteora DBC VirtualPool still on its curve",
    "devnet",
  ],
};
