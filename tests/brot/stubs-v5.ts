/**
 * Purpose: the scaffold's stubs for the kit (six since Sprint 26 built the added prizes, after Sprint 27's seeder and
 *          vouchers, Sprint 25's credits and free openings and Sprint 24's `creator_cancel_campaign`) (V5-PROGRAM-SPEC
 *          sections 4.2 and 4.3):
 *          each one's name,
 *          discriminator, slots in the order of programs/brot-markets/src/instructions/interface.rs (`:w` writable,
 *          `:s` signer; the two event slots follow) and argument layout, and a builder that fills every slot and
 *          argument for a test. The program refuses each with `InstructionNotBuilt` until its sprint. Generated
 *          with the Rust stubs from one table.
 * Version: 0.1.1 (Sprint 49: `BUILT_49`, the pot's eleven, out of `STUBS`; 0.1.0, Sprint 44: the question expansion's 26 stubs, 53 to 77 and 79, with layouts for arguments; 0.0.7,
 *          Sprint 30: 45 to 49 built, none left; 0.0.6, Sprint 26: instructions 38 and 39 built, out of the table, ./instructions-26.ts; 0.0.5, Sprint 27:
 *          40 to 43, ./instructions-27.ts; 0.0.4, Sprint 25: 33 to 36; 0.0.3, Sprint 24: the cancel)
 * Sprint:  23 (the scaffold after gate G0); 24; 25; 26; 27
 */
import type { Address, Instruction, TransactionSigner } from "@solana/kit";

import { data, ix, ro, rw, signer } from "./instructions";
import { encode, type Layout } from "./layouts";
import * as P from "./program";
import * as A from "./structs-questions-args";

/** A slot: its name, whether it is writable, whether it signs. */
export type StubSlot = readonly [name: string, writable: boolean, signer: boolean];
export type Stub = { name: string; discriminator: number; slots: readonly StubSlot[]; args: Layout | null };

// Sprint 30 built the last five of Sprint 23's (the Fornada, ./fornada-kit.ts). Sprint 44's scaffold adds the question
// expansion's 53 to 79 (QUESTION-FORMATS-SPEC section 5.1), every one but 78, `admin_set_formats`, which it builds; their
// arguments are layouts (./structs-questions-args.ts) rather than the old `field:type` strings.
const TABLE: readonly (readonly [string, number, string, Layout | null])[] = [
  ["CakeCreate", 53, "payer:ws config cake:w campaign systemProgram", A.CAKE_CREATE_ARGS],
  ["CakeRelease", 54, "cake:w owner payer:w", null],
  [
    "PotOpen",
    55,
    "creator:ws config:w pot:w potVault:w cake:w question:w credits:w solUsdPrice systemProgram",
    A.POT_OPEN_ARGS,
  ],
  [
    "HousePotOpen",
    56,
    "opener:ws config pot:w potVault:w cake:w question:w solUsdPrice systemProgram",
    A.HOUSE_POT_OPEN_ARGS,
  ],
  [
    "PotJoin",
    57,
    "baker:ws config pot:w potVault:w cake potEntry:w potJoin:w solUsdPrice systemProgram",
    A.POT_JOIN_ARGS,
  ],
  [
    "PotVoucherJoin",
    58,
    "baker:ws config pot:w potVault:w cake potEntry:w potJoin:w solUsdPrice voucher:w loader:w systemProgram",
    A.POT_VOUCHER_JOIN_ARGS,
  ],
  ["PotAddPrize", 59, "sponsor:ws config pot:w potVault:w solUsdPrice systemProgram", A.POT_ADD_PRIZE_ARGS],
  ["CakeRecord", 60, "cake:w owner:w", A.CAKE_RECORD_ARGS],
  ["CakeResolve", 61, "cake:w owner:w", A.CAKE_RESOLVE_ARGS],
  ["LedgerPost", 62, "poster:s ledgerRules cake:w owner:w", A.LEDGER_POST_ARGS],
  ["TeamPotConfirm", 63, "teamMember:s config pot:w", null],
  ["TeamPotVoid", 64, "teamMember:s config pot:w", A.POT_VOID_ARGS],
  ["TeamPotOpenContest", 65, "teamMember:s config pot:w", A.POT_OPEN_CONTEST_ARGS],
  ["PotReread", 66, "pot:w config cake", null],
  ["AdminPotDecide", 67, "admin:s config pot:w", A.POT_DECIDE_ARGS],
  ["PotTally", 68, "pot:w cake potEntry:w baker:w", null],
  ["PotGuessRecount", 69, "pot:w cake", A.POT_GUESS_RECOUNT_ARGS],
  ["PotFinalize", 70, "pot:w config:w cake", null],
  ["PotSettleEntry", 71, "potEntry:w pot:w potVault:w baker:w feeVault:w", null],
  ["PotCollectFee", 72, "pot:w potVault:w feeVault:w", null],
  ["PotSettleCreatorShare", 73, "pot:w potVault:w creator:w", null],
  ["PotSettlePrize", 74, "pot:w potVault:w recipient:w", null],
  ["PotSettleSponsorPrize", 75, "pot:w potVault:w sponsor:w", null],
  ["PotClose", 76, "pot:w potVault:w cake:w question:w rentPayer:w feeVault:w", null],
  ["PotCreatorCancel", 77, "canceller:s config:w pot:w", null],
  ["AdminSetLedger", 79, "admin:ws config ledgerRules:w systemProgram", A.LEDGER_RULES_ARGS],
];

export const SCAFFOLD: readonly Stub[] = TABLE.map(([name, discriminator, slots, args]) => ({
  name,
  discriminator,
  slots: [
    ...slots.split(" ").map((slot): StubSlot => {
      const [slotName, flags = ""] = slot.split(":");
      return [slotName, flags.includes("w"), flags.includes("s")];
    }),
    ["eventAuthority", false, false],
    ["program", false, false],
  ],
  args,
}));

/** Sprint 47 built the Cake's four of kind 19 (`cake_create`, `cake_release`, `cake_record`, `cake_resolve`). */
export const BUILT_47: readonly string[] = ["CakeCreate", "CakeRelease", "CakeRecord", "CakeResolve"];
/** Sprint 49 built the pot's opening, joins, prize, review, contest and cancel (55 to 59, 63 to 67 and 77). */
export const BUILT_49: readonly string[] = [
  "PotOpen",
  "HousePotOpen",
  "PotJoin",
  "PotVoucherJoin",
  "PotAddPrize",
  "TeamPotConfirm",
  "TeamPotVoid",
  "TeamPotOpenContest",
  "PotReread",
  "AdminPotDecide",
  "PotCreatorCancel",
];
/** Sprint 50 built the pot's tally, snapshot, payments and close (68 and 70 to 76). */
/** Sprint 55 built R3's two (62 and 79): the poster's total and the admin's `LedgerRules`. */
export const BUILT_55: readonly string[] = ["LedgerPost", "AdminSetLedger"];
/** Sprint 52 built the guess pot's recount (69). */
export const BUILT_52: readonly string[] = ["PotGuessRecount"];
export const BUILT_50: readonly string[] = [
  "PotTally",
  "PotFinalize",
  "PotSettleEntry",
  "PotCollectFee",
  "PotSettleCreatorShare",
  "PotSettlePrize",
  "PotSettleSponsorPrize",
  "PotClose",
];
/** The stubs the program still refuses with `InstructionNotBuilt`; `SCAFFOLD` keeps the layouts of every one. */
export const STUBS: readonly Stub[] = SCAFFOLD.filter(
  (s) =>
    !BUILT_47.includes(s.name) &&
    !BUILT_49.includes(s.name) &&
    !BUILT_50.includes(s.name) &&
    !BUILT_52.includes(s.name) &&
    !BUILT_55.includes(s.name),
);

/** Where a test's builder points each named slot: the signer, and the accounts its fixtures derive from it. */
export async function stubAddresses(who: Address, campaignId = 7n): Promise<Record<string, Address>> {
  const campaign = await P.campaignPda(campaignId);
  const fornada = await P.fornadaPda(campaignId);
  const signers = ["authority", "creator", "opener", "canceller", "sponsor", "seeder", "loader", "baker", "admin"];
  // Sprint 44: the question expansion's signers and payees; its pot is the zero key's question's.
  signers.push("payer", "poster", "teamMember", "recipient", "rentPayer");
  const pot = await P.potPda(new Uint8Array(32));
  const potEntry = await P.potEntryPda(pot, who, 0);
  return {
    ...Object.fromEntries(signers.map((name) => [name, who])),
    config: await P.configPda(),
    feeVault: await P.feeVaultPda(),
    systemProgram: P.SYSTEM_PROGRAM_ID,
    eventAuthority: P.EVENT_AUTHORITY,
    program: P.PROGRAM_ID,
    campaign,
    vault: await P.vaultPda(campaign),
    entry: await P.entryPda(campaign, who),
    join: await P.joinPda(campaign, who, 0),
    metricAccount: P.BTC_USD_ACCOUNT,
    solUsdPrice: P.SOL_USD_ACCOUNT,
    credits: await P.creditsPda(who),
    question: await P.questionPda(new Uint8Array(32)),
    prizeSponsor: await P.prizeSponsorPda(campaign, who),
    voucher: await P.voucherPda(who, 0n),
    rentPayer: who,
    usdcMint: P.WSOL_MINT,
    feeVaultToken: P.WSOL_MINT,
    tokenProgram: P.SPL_TOKEN_PROGRAM_ID,
    fornada,
    ticket: await P.ticketPda(fornada, who, 0),
    // Sprint 44: the question expansion's accounts.
    pot,
    potVault: await P.potVaultPda(pot),
    cake: await P.potCakePda(pot),
    owner: pot,
    potEntry,
    potJoin: await P.potJoinPda(potEntry, 0),
    ledgerRules: await P.ledgerRulesPda(),
  };
}

/** `stub` with every slot at `stubAddresses(who)` (or `at`), signed by `who`, and zero arguments unless `values`. */
export async function stubIx(
  stub: Stub,
  who: TransactionSigner,
  values: Record<string, unknown> = {},
  at: Record<string, Address> = {},
): Promise<Instruction> {
  const addresses = { ...(await stubAddresses(who.address)), ...at };
  const accounts = stub.slots.map(([name, writable, signs]) =>
    signs ? signer(who, writable) : writable ? rw(addresses[name]) : ro(addresses[name]),
  );
  return ix(accounts, data(stub.discriminator, stub.args ? encode(stub.args, values) : undefined));
}

/** The stub named `name`. */
export const stub = (name: string): Stub => {
  const found = SCAFFOLD.find((s) => s.name === name);
  if (!found) throw new Error(`no stub ${name}`);
  return found;
};
