/**
 * Purpose: the question expansion's account sizes, type tags, layout versions and seeds (QUESTION-FORMATS-SPEC 1.0.2
 *          section 4): `Cake`, `Pot`, `PotEntry`, `PotJoin` and `LedgerRules`, merged by ./constants-accounts.ts and
 *          (the seeds) by `SEEDS` in ./constants.ts; tests/sdk/contract-accounts.test.ts compares the sizes, tags and
 *          versions with state/mod.rs and each type's `zero_copy!`, tests/sdk/contract-questions.test.ts the seeds with
 *          constants/questions.rs. The devnet build's accounts only (./clusters.ts).
 * Version: 0.2.0 (Sprint 44, lane qw: the seeds; 0.1.0, lane qp: the sizes, tags and versions)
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

/**
 * The seeds of constants/questions.rs: `["cake", campaign]`, a pot's `["pot_cake", pot]`, `["pot", question_key]`,
 * `["pot_vault", pot]`,
 * `["pot_entry", pot, baker, answer]`, `["pot_join", entry, index]` and `["ledger_rules"]`.
 */
export const SEEDS_QUESTIONS = {
  cake: "cake",
  potCake: "pot_cake",
  pot: "pot",
  potVault: "pot_vault",
  potEntry: "pot_entry",
  potJoin: "pot_join",
  ledgerRules: "ledger_rules",
} as const;
