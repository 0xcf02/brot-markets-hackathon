/**
 * Purpose: R3's rules account and the config's formats section (QUESTION-FORMATS-SPEC 1.0.2 sections 4 and 12), each
 *          in the field order of its Rust struct, with the devnet build's wider `ConfigChanged` (section 9). The
 *          independent oracle tests/brot/idl.test.ts holds to the IDL; ./structs-questions.ts re-exports them.
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold; moved out of ./structs-questions.ts in its fix round)
 */
import type { Layout } from "./layouts";
import { CONFIG_CHANGED } from "./structs-config";

export const RULE_HASH: Layout = [["hash", { bytes: 32 }]];
export const LEDGER_RULES: Layout = [
  ...["tag", "version", "bump"].map((name) => [name, "u8"] as const),
  ["set", "bool"],
  ["ledger_poster", "pubkey"],
  ["rule_allowlist", { array: { struct: RULE_HASH }, len: 4 }],
  ["_reserved", { bytes: 28 }],
];

export const FORMATS_SECTION: Layout = [
  ["section_set", "bool"],
  ...["formats_enabled", "public_kinds", "public_sources"].map((name) => [name, "u32"] as const),
  ["fee_cap_bps", "u16"],
  ...["price_grace_secs", "counter_grace_secs", "cake_min_entry_secs", "cake_min_window_secs"].map(
    (name) => [name, "u32"] as const,
  ),
  ["subject_floors_usd", { array: "u64", len: 14 }],
  ["max_subjects", "u8"],
  ["max_answers", "u8"],
  ["price_failure_house", "bool"],
  ["_reserved", { bytes: 14 }],
];

/** The devnet build's `ConfigChanged` as the IDL types it, and as an event decodes it: the formats section last. */
export const CONFIG_CHANGED_WITH_FORMATS: Layout = [
  ["base", { struct: CONFIG_CHANGED }],
  ["formats", { struct: FORMATS_SECTION }],
];
export const CONFIG_CHANGED_DEVNET: Layout = [...CONFIG_CHANGED, ["formats", { struct: FORMATS_SECTION }]];
