// Purpose: the accounts Sprint 54's house-demonstration readers (kinds 15 to 18: VPC, VKL, VKV, VHB) are tested on,
//          for scripts/capture-fixtures.ts: Kamino Lend reserves, Kamino Vaults' VaultState, pepper_curve's Curve and
//          the hub's BurnState, read-only, captured ahead of the sprint under D36 [FD 2026-11-29: captures authorised,
//          read-only, no transaction].
// Version: 0.0.1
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
// the vaults' fee fields still need an account read at two slots, which no capture here holds.

export const HOUSE_FIXTURES: Record<string, [string, string, "mainnet" | "devnet"]> = {
  "house-kamino-reserve-mainnet": [
    "d4A2prbA2whesmvHaL88BH6Ewn5N4bTSU2Ze8P6Bc4Q",
    "Kamino Lend Reserve (KLend2g3…), the main market (7u3HeHxY…), its SOL reserve (wSOL mint at byte 128), 8,624 bytes, discriminator 2bf2ccca1af73b7f (kind 16, VKL)",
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
  "house-hub-burnstate-devnet": [
    "AmpRKpy32ihbMowZvPqLmCMcXPUj5DGTueLwFdaLWuC3",
    "hub BurnState on devnet, the same address as on mainnet and the only one there (inventory E16) (kind 18, VHB)",
    "devnet",
  ],
};
