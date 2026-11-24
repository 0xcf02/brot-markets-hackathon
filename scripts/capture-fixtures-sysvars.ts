// Purpose: the two sysvars a Clock subject names (kind 9, QUESTION-FORMATS-SPEC 1.0.2 section 3.2), for
//          scripts/capture-fixtures.ts, on both clusters: the Clock (40 bytes) and the EpochSchedule (33 bytes), so the
//          readers check their owner and size on real bytes, and devnet's EpochSchedule, which holds 8,192 slots an
//          epoch while its Clock counts 432,000, stays on record.
// Version: 0.1.0
// Sprint:  46 (moved out of capture-fixtures.ts in the fix round, which kept that file under 200 lines)
//
// Captured on 2026-11-19 from the public mainnet and devnet RPCs: `bun run scripts/capture-fixtures.ts sysvar`.

/** name -> [address, what it is, cluster the bytes come from], as in capture-fixtures.ts. */
export const SYSVAR_FIXTURES: Record<string, [string, string, "mainnet" | "devnet"]> = {
  "sysvar-clock-mainnet": ["SysvarC1ock11111111111111111111111111111111", "The Clock sysvar, 40 bytes", "mainnet"],
  "sysvar-clock-devnet": ["SysvarC1ock11111111111111111111111111111111", "The Clock sysvar, 40 bytes", "devnet"],
  "sysvar-epoch-schedule-mainnet": [
    "SysvarEpochSchedu1e111111111111111111111111",
    "The EpochSchedule sysvar, 33 bytes",
    "mainnet",
  ],
  "sysvar-epoch-schedule-devnet": [
    "SysvarEpochSchedu1e111111111111111111111111",
    "The EpochSchedule sysvar, 33 bytes",
    "devnet",
  ],
};
