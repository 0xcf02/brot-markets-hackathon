/**
 * Purpose: the question expansion's program-derived addresses (QUESTION-FORMATS-SPEC 1.0.2 section 4), from the seeds
 *          of constants/questions.rs (`SEEDS_QUESTIONS`): a Cake (its owner a pot or a kind 19 campaign), a pot and
 *          its data-less SOL vault, a baker's entry on one answer, one join, and R3's rules. The devnet build's
 *          accounts only (./clusters.ts). tests/sdk/contract-questions.test.ts compares each with the test kit's own
 *          derivation (tests/brot/program-questions.ts).
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold, lane qw)
 */
import { getAddressEncoder, getProgramDerivedAddress, getU32Encoder, type Address } from "@solana/kit";

import { PROGRAM_ID, SEEDS } from "./constants";

const key = (value: Address) => getAddressEncoder().encode(value);
const derive = (seeds: Parameters<typeof getProgramDerivedAddress>[0]["seeds"]) =>
  getProgramDerivedAddress({ programAddress: PROGRAM_ID, seeds });

/** `["cake", campaign]`: a kind 19 Cake, the seeds naming its one owner, the campaign's address. */
export const findCakePda = (owner: Address) => derive([SEEDS.cake, key(owner)]);
/** `["pot_cake", pot]`: a pot's Cake, at a seed of its own that no kind 19 `cake_create` can reach (Sprint 49). */
export const findPotCakePda = (pot: Address) => derive([SEEDS.potCake, key(pot)]);
/** `["pot", question_key]`: one pot per question while its marker exists; the key is a 32-byte hash. */
export const findPotPda = (questionKey: Uint8Array) => {
  if (questionKey.length !== 32) throw new RangeError("a question key is 32 bytes");
  return derive([SEEDS.pot, questionKey]);
};
/** `["pot_vault", pot]`: data-less, a SOL pot's lamports (a USDC pot's token vault is today's `["vault_token", pot]`). */
export const findPotVaultPda = (pot: Address) => derive([SEEDS.potVault, key(pot)]);
/** `["pot_entry", pot, baker, answer]`: one wallet's money on one answer; a guess pot's entry is answer 0. */
export const findPotEntryPda = (pot: Address, baker: Address, answer: number) => {
  if (!Number.isInteger(answer) || answer < 0 || answer > 255) throw new RangeError("an answer is one byte");
  return derive([SEEDS.potEntry, key(pot), key(baker), Uint8Array.of(answer)]);
};
/** `["pot_join", entry, index as u32 LE]`: one account per join. */
export const findPotJoinPda = (entry: Address, index: number) =>
  derive([SEEDS.potJoin, key(entry), getU32Encoder().encode(index)]);
/** `["ledger_rules"]`: one per program (the `ledger-post` feature's). */
export const findLedgerRulesPda = () => derive([SEEDS.ledgerRules]);

export const cakeAddress = async (owner: Address) => (await findCakePda(owner))[0];
export const potCakeAddress = async (pot: Address) => (await findPotCakePda(pot))[0];
export const potAddress = async (questionKey: Uint8Array) => (await findPotPda(questionKey))[0];
export const potVaultAddress = async (pot: Address) => (await findPotVaultPda(pot))[0];
export const potEntryAddress = async (pot: Address, baker: Address, answer: number) =>
  (await findPotEntryPda(pot, baker, answer))[0];
export const potJoinAddress = async (entry: Address, index: number) => (await findPotJoinPda(entry, index))[0];
export const ledgerRulesAddress = async () => (await findLedgerRulesPda())[0];
