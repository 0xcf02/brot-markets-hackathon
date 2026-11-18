/**
 * Purpose: the question expansion's five accounts decoded from their bytes (QUESTION-FORMATS-SPEC 1.0.2 section 4):
 *          `Cake` (tag 14), `Pot` (15), `PotEntry` (16), `PotJoin` (17) and `LedgerRules` (18), each after the loader's
 *          four checks in the program's order (owner, exact size, type tag, layout version; ./accounts.ts), with
 *          Codama's codecs from the Shank IDL, and the filters that list one kind of them. The devnet build's accounts
 *          only: the mainnet build has no tag past 13 (./clusters.ts), so no mainnet account ever decodes here. A
 *          bool field is 0 or 1, never another byte (`BadBool`).
 * Version: 0.1.1 (Sprint 44's fix round: strict bools)
 * Sprint:  44 (the question expansion's scaffold, lane qw)
 *
 * Nothing creates these accounts yet (instructions 53 to 79 are stubs until their sprints): the decoders are here so
 * that the site, the indexer and the keeper read them the day the program writes them, and refuse what the program's
 * loader refuses. tests/sdk/accounts-questions.test.ts holds them to the test kit's hand-written layouts.
 */
import {
  getCakeDecoder,
  getLedgerRulesDecoder,
  getPotDecoder,
  getPotEntryDecoder,
  getPotJoinDecoder,
  type Cake,
  type LedgerRules,
  type Pot,
  type PotEntry,
  type PotJoin,
} from "../idl/generated/accounts";
import { AccountRefused, loaderChecked, type RawAccount } from "./accounts";
import { QUESTION_CONSTANTS } from "./questions-constants";

export type { Cake, LedgerRules, Pot, PotEntry, PotJoin } from "../idl/generated/accounts";
export type {
  CakeContent,
  CakeRecord,
  CakeSubject,
  PotBooks,
  PotGuess,
  PotSnapshot,
  PotSponsor,
} from "../idl/generated/types";
/** The expansion's enums (section 11), appended by position as every enum of the program. */
export { CakeState, Format, PotSettleMode, SubjectSource, Unit } from "../idl/generated/types";

/**
 * The bool fields' offsets (Codama reads a byte as `byte === 1`, so a 2 would read as false): the Cake's
 * `content.order_desc` (header 9 + owner 33 + four 8-byte times + `currency`) and `LedgerRules.set`. Strict: a byte
 * other than 0 or 1 is refused (`BadBool`), as the decoders refuse an out-of-range enum.
 */
export const BOOL_OFFSETS = { cake: [75], ledgerRules: [3] } as const;

function strict(account: RawAccount, kind: keyof typeof BOOL_OFFSETS): Uint8Array {
  const data = loaderChecked(account, kind);
  if (BOOL_OFFSETS[kind].some((at) => data[at] > 1)) throw new AccountRefused("BadBool", kind);
  return data;
}

/** A Cake: what a question reads, its answers, its records and its result (section 4.1). */
export const decodeCake = (account: RawAccount): Cake => getCakeDecoder().decode(strict(account, "cake"));
/** A Pot: the money of one question with N answers (section 4.2). */
export const decodePot = (account: RawAccount): Pot => getPotDecoder().decode(loaderChecked(account, "pot"));
/** A PotEntry: one baker's money on one answer (section 4.3). */
export const decodePotEntry = (account: RawAccount): PotEntry =>
  getPotEntryDecoder().decode(loaderChecked(account, "potEntry"));
/** A PotJoin: one join, read and closed by `pot_tally` (section 4.3). */
export const decodePotJoin = (account: RawAccount): PotJoin =>
  getPotJoinDecoder().decode(loaderChecked(account, "potJoin"));
/** R3's poster and rules (section 4.4; the `ledger-post` feature's). */
export const decodeLedgerRules = (account: RawAccount): LedgerRules =>
  getLedgerRulesDecoder().decode(strict(account, "ledgerRules"));

const C = QUESTION_CONSTANTS;
/** The Cake's `flags` (constants/questions.rs): a house demonstration, an R3 subject, the manipulable sentence. */
export const CAKE_FLAGS = {
  houseDemo: C.CAKE_FLAG_HOUSE_DEMO,
  ledger: C.CAKE_FLAG_LEDGER,
  manipulable: C.CAKE_FLAG_MANIPULABLE,
} as const;
/** The Pot's `flags` (constants/questions.rs): opened by the house, with a partner's credit, in USDC. */
export const POT_FLAGS = { house: C.POT_FLAG_HOUSE, credit: C.POT_FLAG_CREDIT, usdc: C.POT_FLAG_USDC } as const;

/** The answers a Cake's `winners` bitmask names, in order (bit n is answer n; a tie names several, section 7.3). */
export const cakeWinners = (cake: Pick<Cake, "winners" | "answerCount">): number[] =>
  Array.from({ length: cake.answerCount }, (_, i) => i).filter((i) => (cake.winners >>> i) & 1);
