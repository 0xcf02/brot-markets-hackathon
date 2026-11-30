// Purpose: the accounts Sprint 54's house-demonstration readers (kinds 15 to 18: VPC, VKL, VKV, VHB) are tested on,
//          for scripts/capture-fixtures.ts: Kamino Lend reserves, Kamino Vaults' VaultState, pepper_curve's Curve and
//          the hub's BurnState, read-only, captured ahead of the sprint under D36 [FD 2026-11-29: captures authorised,
//          read-only, no transaction].
// Version: 0.0.2 (2026-11-30: kinds 11 to 14's D36 captures and the reserve's second read; 0.0.1, kinds 15 to 18)
// Sprint:  54 (docs/sprints/sprint-54-questions-house-readers-kamino-pepper-hub.md), prepared on 2026-11-30
//
// Captured on 2026-11-30 from the public mainnet and devnet RPCs: `bun run scripts/capture-fixtures.ts house`. The
// accounts were found by their Anchor discriminator (sha256("account:<Name>")[0..8]) in a getProgramAccounts with a
// memcmp at offset 0, except KLend on mainnet, too large for a public getProgramAccounts (its reserve was read by
// address). What the search found, at mainnet slot 475,825,58x and devnet slot 528,002,7xx:
//
//   | Account (program)                          | Discriminator      | Mainnet                 | Devnet                     |
//   |--------------------------------------------|--------------------|-------------------------|----------------------------|
//   | Reserve (KLend2g3…), 8,624 bytes           | 2bf2ccca1af73b7f   | read by address         | 357                        |
//   | VaultState (KvauGMsp…), 62,552 bytes       | e4c452a562d2eb98   | 204                     | **0**                      |
//   | Curve (pepper_curve CDPwGWGW…), 196 bytes  | bfb4f942b44733b6   | **0**                   | **54**                     |
//   | BurnState (hub 7c5oPs9G…), 113 bytes       | 159dd6ecb0854634   | 1 (AmpRKpy3…)           | 1 (the same address)       |
//
// Two findings against the sprint file, for its orchestrator:
// - pepper_curve is the other way round from "tested on mainnet bytes": the program at CDPwGWGW… holds 148 accounts on
//   mainnet and none is a `Curve` (their discriminators match neither `Curve` nor `Position`; the most common is
//   16b7f99df75f9660, 88 bytes, 90 accounts), while devnet holds 54 `Curve`s. So the curve's bytes come from devnet;
//   whether mainnet runs another build or another program for its curves is open [AC]. Which of the 54 have graduated
//   (`graduated_at`) needs the layout; the three below were the first the search returned, not chosen by state.
// - Kamino Vaults has no `VaultState` on devnet (inventory E14 confirmed by a full search, not eight transactions):
//   the vault questions (41, 61, 70) need a vault Brot creates there first (the house-accounts list of pass `qs`).
// The two mainnet vaults are the first two the search returned, not chosen by fees: question 40's falling counter and
// the vaults' fee fields still need an account read at two slots: the reserve has two (below), the vaults do not.
//
// The reserve read again (`house-kamino-reserve-mainnet-later`, 19,265 slots after the first): reading the layout
// from Kamino's source (`mint_decimals` at 272 holds 9 for SOL), `accumulated_protocol_fees_sf` (u128 at 344, a 60-bit
// fraction) went from 552.9907 to 554.9063 SOL and never fell in that window. Whether it falls when the fees are
// redeemed needs a read on either side of a redemption, which this window does not hold [AC].
//
// Kinds 11 to 14 (Sprint 53's readers), the captures D36 lists (QUESTION-FORMATS-SPEC 1.0.7, §19), found the same way
// on 2026-11-30 (mainnet slot 475,845,7xx, devnet 528,020,7xx to 528,020,9xx):
// - Kind 12, the older AMM (`Eo7WjKq6…`, 952-byte `Pool`): 69,929 pools on mainnet, 49,179 with a non-zero u64 at 395;
//   4,945 on devnet, 2,794 non-zero. The pool with the largest value on each, and the mainnet one read twice
//   (`-later`, 6,316 slots after the first: the two are byte-identical, so they show no movement). Whether 395 IS `total_locked_lp` is the program lane's to prove on these bytes; the counts only say
//   the offset is not padding.
// - Kind 11, DAMM v2 on devnet (34,531 pools; fee modes 0: 9,551, 1: 21,450, 2: 3,530): `983MkBTa…` (mode 0, wSOL as
//   B), a mode 2 pool with wSOL as B, one with wSOL as A (the rule refuses SOL as A under every mode but 0), and a
//   mode 1 pool with wSOL as B.
// - Kind 13, `PoolState` (1,544 bytes) with a wSOL side: Raydium's devnet program (8,131 pools, 6,085 with wSOL),
//   PancakeSwap on devnet (10, 8). Stabble's 12 devnet pools have **no wSOL side**, so its devnet bytes come from a
//   pool without one and its wSOL bytes from mainnet (17 pools, 6 with wSOL).
// - Kind 14, DBC on devnet: the graduated curve's (`dbc-pool-devnet-graduated`) `PoolConfig` `9xGXNbh3…` holds a **1
//   at byte 234**, the first real 1,048-byte config with one (17,659 devnet configs do); and a curve launched by time
//   still on its curve (`finish_curve_timestamp` 0, `activation_point` 1,794,412,196) with its config.
// - The Fornada read: Brot's program `6RQ6BrBy…` is on devnet and holds no Fornada (no 512-byte account and no account
//   tagged 11 at byte 0, devnet slot 528,021,235), so none holds a demonstration as a leg (§19). Read again before the
//   Fornada's switch.

export const HOUSE_FIXTURES: Record<string, [string, string, "mainnet" | "devnet"]> = {
  "house-kamino-reserve-mainnet": [
    "d4A2prbA2whesmvHaL88BH6Ewn5N4bTSU2Ze8P6Bc4Q",
    "Kamino Lend Reserve (KLend2g3…), the main market (7u3HeHxY…), its SOL reserve (wSOL mint at byte 128), 8,624 bytes, discriminator 2bf2ccca1af73b7f (kind 16, VKL)",
    "mainnet",
  ],
  "house-kamino-reserve-mainnet-later": [
    "d4A2prbA2whesmvHaL88BH6Ewn5N4bTSU2Ze8P6Bc4Q",
    "The same SOL reserve read again at a later slot, for question 40: whether accumulated_protocol_fees_sf can fall (kind 16, VKL)",
    "mainnet",
  ],
  "house-kamino-reserve-devnet": [
    "HRwMj8uuoGVWCanKzKvpTWN5ZvXjtjKGxcFbn2qTPKMW",
    "Kamino Lend Reserve on devnet, the one inventory E13 names (kind 16, VKL)",
    "devnet",
  ],
  "house-kamino-vault-mainnet-a": [
    "5YxwKgsvyTdT8q2CBgwA4L9BKbnKNrB66K9wUzij5wH",
    "Kamino Vaults VaultState (KvauGMsp…), 62,552 bytes, discriminator e4c452a562d2eb98; none exists on devnet (kind 17, VKV)",
    "mainnet",
  ],
  "house-kamino-vault-mainnet-b": [
    "8AMY55aBV8JboErk4H4hzCsiApnxKxnFtpKi9t8qMTH",
    "Kamino Vaults VaultState, a second vault for the comparisons (61, 70) (kind 17, VKV)",
    "mainnet",
  ],
  "house-pepper-curve-devnet-a": [
    "mAxWV4hgkYLnvWLGxzGRqPSTD3jKDmCLpr9wxCmyYME",
    "pepper_curve Curve (CDPwGWGW…), 196 bytes, discriminator bfb4f942b44733b6; none exists on mainnet (kind 15, VPC)",
    "devnet",
  ],
  "house-pepper-curve-devnet-b": [
    "3XkgQpjNtHZuWnBNotp8swobNUkDuovvSEFg4ijUmXsV",
    "pepper_curve Curve, devnet, a second of the 54 (kind 15, VPC)",
    "devnet",
  ],
  "house-pepper-curve-devnet-c": [
    "3w2z2J5yhQxhMPgaUQNxx6v6i6QGKpTMhFf6fdsuFnDh",
    "pepper_curve Curve, devnet, a third of the 54 (kind 15, VPC)",
    "devnet",
  ],
  "house-hub-burnstate-mainnet": [
    "AmpRKpy32ihbMowZvPqLmCMcXPUj5DGTueLwFdaLWuC3",
    "hub BurnState (7c5oPs9G…), 113 bytes, discriminator 159dd6ecb0854634, the only one on mainnet (kind 18, VHB)",
    "mainnet",
  ],
  "house-amm-pool-mainnet": [
    "DRrgWUdUViWHaVudgYwVS8ca8aUkhrXLGrKsyx4HNPZY",
    "Meteora older AMM Pool (Eo7WjKq6…), 952 bytes, the largest u64 at 395 on mainnet (kind 12, total_locked_lp)",
    "mainnet",
  ],
  "house-amm-pool-mainnet-later": [
    "DRrgWUdUViWHaVudgYwVS8ca8aUkhrXLGrKsyx4HNPZY",
    "The same older AMM pool read again at a later slot (kind 12, offset 395 twice)",
    "mainnet",
  ],
  "house-amm-pool-devnet": [
    "9hngHs2FTi3FLaprNWBLEZCgRSKwQopSym3u8e3f9V17",
    "Meteora older AMM Pool on devnet, the largest u64 at 395 there (kind 12)",
    "devnet",
  ],
  "house-damm-devnet-983mkbta": [
    "983MkBTadPPcuucxCKWoS3dvMzA6KJZENG1XZ1h3mZ8K",
    "DAMM v2 Pool on devnet named by D36, fee mode 0, wSOL as token B (kind 11)",
    "devnet",
  ],
  "house-damm-devnet-mode2-solb": [
    "16LT6jUQ8QJQqF1J9JjoGwnDvFnuyXkQYKTwEY2kLZL",
    "DAMM v2 Pool on devnet, fee mode 2 (byte 484), wSOL as token B (kind 11)",
    "devnet",
  ],
  "house-damm-devnet-mode2-sola": [
    "6TuXQw1xbZMmAYB9AYPNoxv8VYCBgSZZetD3wgdvU35",
    "DAMM v2 Pool on devnet, fee mode 2, wSOL as token A: the opening refuses it (kind 11)",
    "devnet",
  ],
  "house-damm-devnet-mode1-solb": [
    "13FbJuYiVvUGXb4iDJJCQuW3t8Gc8yC89Ep4unzTNy7",
    "DAMM v2 Pool on devnet, fee mode 1, wSOL as token B (kind 11)",
    "devnet",
  ],
  "house-clmm-raydium-devnet": [
    "1AosCDyRPcYxx3fswbfYSSfgWRCvS465hRvTZZTLMyR",
    "PoolState under Raydium CLMM's devnet program (devi51mZ…), 1,544 bytes, a wSOL side (kind 13)",
    "devnet",
  ],
  "house-clmm-pancakeswap-devnet": [
    "12ihLfcRAen93T7FwSFGTiGPSMuXfxnvXCaLGcmEWDqH",
    "PoolState under PancakeSwap (HpNfyc2S…) on devnet, a wSOL side (kind 13)",
    "devnet",
  ],
  "house-clmm-stabble-devnet": [
    "r75K5hnp5qZEmj2mGzQfnTnD9P6Jnx7Y3rDyaU3grxj",
    "PoolState under Stabble (6dMXqGZ3…) on devnet; none of its 12 devnet pools has a wSOL side (kind 13)",
    "devnet",
  ],
  "house-clmm-stabble-mainnet": [
    "Qiv197UKaJ3eDkxnAXzah3BoKLceCGNr3R4DtLhVyFN",
    "PoolState under Stabble on mainnet, a wSOL side (kind 13)",
    "mainnet",
  ],
  "house-dbc-config-devnet-graduated": [
    "9xGXNbh3iH1iqU5DoHQMSJjFWTQssoZJRtYra5taVeAL",
    "DBC PoolConfig of dbc-pool-devnet-graduated, 1,048 bytes, a 1 at byte 234 (activation_type) (kind 14)",
    "devnet",
  ],
  "house-dbc-pool-devnet-timed": [
    "zvevvfzBCtmXfLJPgz5sMxbUhKdGYaHxsw6pAoSQziV",
    "DBC VirtualPool on devnet launched by time and still on its curve (finish_curve_timestamp 0) (kind 14)",
    "devnet",
  ],
  "house-dbc-config-devnet-timed": [
    "1QfcJGxeiA42LZehhiyiAkjtv81585AdtkVZnQD6gMV",
    "DBC PoolConfig of house-dbc-pool-devnet-timed, byte 234 at 1 (kind 14)",
    "devnet",
  ],
  "house-hub-burnstate-devnet": [
    "AmpRKpy32ihbMowZvPqLmCMcXPUj5DGTueLwFdaLWuC3",
    "hub BurnState on devnet, the same address as on mainnet and the only one there (inventory E16) (kind 18, VHB)",
    "devnet",
  ],
};
