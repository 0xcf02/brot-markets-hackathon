/**
 * Purpose: the question expansion's numbers for the LiteSVM tests (QUESTION-FORMATS-SPEC 1.0.2 sections 4, 5.1 and
 *          11): instructions 53 to 79, the new enums and account tags, and the new accounts' PDAs. ./program.ts spreads
 *          `IX_QUESTIONS` into `IX` and the tags and versions into its own tables.
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold). The devnet build carries all of it; the mainnet build none.
 */
import { getAddressEncoder, getProgramDerivedAddress, type Address } from "@solana/kit";

/** Instructions 53 to 79: every one a stub (`InstructionNotBuilt`) but `ADMIN_SET_FORMATS`, built in Sprint 44. */
export const IX_QUESTIONS = {
  CAKE_CREATE: 53,
  CAKE_RELEASE: 54,
  POT_OPEN: 55,
  HOUSE_POT_OPEN: 56,
  POT_JOIN: 57,
  POT_VOUCHER_JOIN: 58,
  POT_ADD_PRIZE: 59,
  CAKE_RECORD: 60,
  CAKE_RESOLVE: 61,
  LEDGER_POST: 62,
  TEAM_POT_CONFIRM: 63,
  TEAM_POT_VOID: 64,
  TEAM_POT_OPEN_CONTEST: 65,
  POT_REREAD: 66,
  ADMIN_POT_DECIDE: 67,
  POT_TALLY: 68,
  POT_GUESS_RECOUNT: 69,
  POT_FINALIZE: 70,
  POT_SETTLE_ENTRY: 71,
  POT_COLLECT_FEE: 72,
  POT_SETTLE_CREATOR_SHARE: 73,
  POT_SETTLE_PRIZE: 74,
  POT_SETTLE_SPONSOR_PRIZE: 75,
  POT_CLOSE: 76,
  POT_CREATOR_CANCEL: 77,
  ADMIN_SET_FORMATS: 78,
  ADMIN_SET_LEDGER: 79,
} as const;

/** Kinds 9 to 19, numbered and each refused at opening until its reader exists. */
export const READER_KIND_QUESTIONS = {
  ClockAtLeast: 9,
  StakeShareAtLeast: 10,
  DammV2FeesAtLeast: 11,
  AmmLockedLpAtLeast: 12,
  ClmmFeesAtLeast: 13,
  DbcGraduatedWithin: 14,
  PepperGraduated: 15,
  KaminoReserveFeesAtLeast: 16,
  KaminoVaultFeesAtLeast: 17,
  HubBurnedAtLeast: 18,
  CakeAnswer: 19,
} as const;

export const SubjectSource = {
  PythPrice: 0,
  StakePoolYield: 1,
  StakePoolSize: 2,
  VoteStake: 3,
  Clock: 4,
  DbcGraduation: 5,
  DammV2Fees: 6,
  AmmLockedLp: 7,
  ClmmFees: 8,
  PepperGraduation: 9,
  KaminoReserveFees: 10,
  KaminoVaultFees: 11,
  HubBurns: 12,
  Ledger: 13,
} as const;
export const Format = {
  OverUnder: 0,
  Duel: 1,
  MultipleChoice: 2,
  Ranges: 3,
  Race: 4,
  When: 5,
  HowMany: 6,
  Ranking: 7,
  Guess: 8,
} as const;
export const Unit = {
  UsdPrice: 0,
  Lamports: 1,
  TokenUnits: 2,
  Slots: 3,
  Epochs: 4,
  UnixSeconds: 5,
  Count: 6,
  Milliseconds: 7,
  Bps: 8,
  LamportsPerToken: 9,
} as const;
export const PotSettleMode = { Split: 0, OneSided: 1, NobodyRight: 2, Refund: 3 } as const;
export const CakeState = { Open: 0, Resolved: 1, Void: 2 } as const;

export const ACCOUNT_TAG_QUESTIONS = { Cake: 14, Pot: 15, PotEntry: 16, PotJoin: 17, LedgerRules: 18 } as const;
export const LAYOUT_VERSION_QUESTIONS = { Cake: 1, Pot: 1, PotEntry: 1, PotJoin: 1, LedgerRules: 1 } as const;

const text = (s: string) => new TextEncoder().encode(s);
const key = (a: Address) => getAddressEncoder().encode(a);
const u32le = (v: number) => Uint8Array.from([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24]);
const PROGRAM = "6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt" as Address;
type Seeds = Parameters<typeof getProgramDerivedAddress>[0]["seeds"];
const pda = async (seeds: Seeds) => (await getProgramDerivedAddress({ programAddress: PROGRAM, seeds }))[0];

/** `["cake", campaign]`: a kind 19 campaign's Cake. */
export const cakePda = (owner: Address) => pda([text("cake"), key(owner)]);
/** `["pot_cake", pot]`: a pot's Cake, at a seed of its own (Sprint 49's fix round). */
export const potCakePda = (pot: Address) => pda([text("pot_cake"), key(pot)]);
/** `["pot", question_key]`. */
export const potPda = (questionKey: Uint8Array) => pda([text("pot"), questionKey]);
/** `["pot_vault", pot]`, data-less. */
export const potVaultPda = (pot: Address) => pda([text("pot_vault"), key(pot)]);
/** `["pot_entry", pot, baker, answer]`. */
export const potEntryPda = (pot: Address, baker: Address, answer: number) =>
  pda([text("pot_entry"), key(pot), key(baker), Uint8Array.of(answer)]);
/** `["pot_join", entry, index]`, the index a little-endian u32. */
export const potJoinPda = (entry: Address, index: number) => pda([text("pot_join"), key(entry), u32le(index)]);
/** `["ledger_rules"]`. */
export const ledgerRulesPda = () => pda([text("ledger_rules")]);
