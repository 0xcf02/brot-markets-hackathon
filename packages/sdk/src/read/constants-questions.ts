/**
 * Purpose: the question expansion's account sizes, type tags and layout versions (QUESTION-FORMATS-SPEC 1.0.2 section
 *          4): `Cake`, `Pot`, `PotEntry`, `PotJoin` and `LedgerRules`, merged by ./constants-accounts.ts;
 *          tests/sdk/contract-accounts.test.ts compares them with state/mod.rs and each type's `zero_copy!`. The
 *          devnet build's accounts only; their decoders come with lane qw's pass.
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold)
 */

export const ACCOUNT_LEN_QUESTIONS = {
  cake: 2_048,
  pot: 1_536,
  potEntry: 192,
  potJoin: 160,
  ledgerRules: 192,
} as const;
export const ACCOUNT_TAG_QUESTIONS = { cake: 14, pot: 15, potEntry: 16, potJoin: 17, ledgerRules: 18 } as const;
export const LAYOUT_VERSION_QUESTIONS = { cake: 1, pot: 1, potEntry: 1, potJoin: 1, ledgerRules: 1 } as const;
