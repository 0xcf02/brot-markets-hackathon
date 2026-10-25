/**
 * Purpose: the scaffold's seventeen stubs for the kit (V5-PROGRAM-SPEC sections 4.2 and 4.3): each one's name,
 *          discriminator, slots in the order of programs/brot-markets/src/instructions/interface.rs (`:w` writable,
 *          `:s` signer; the two event slots follow) and argument layout, and a builder that fills every slot and
 *          argument for a test. The program refuses each with `InstructionNotBuilt` until its sprint. Generated
 *          with the Rust stubs from one table.
 * Version: 0.0.2 (the scaffold's review: V1's co-creator and its split in the credit opening's arguments)
 * Sprint:  23 (the scaffold after gate G0)
 */
import type { Address, Instruction, TransactionSigner } from "@solana/kit";

import { data, ix, ro, rw, signer } from "./instructions";
import { encode, type FieldType, type Layout } from "./layouts";
import * as P from "./program";

/** A slot: its name, whether it is writable, whether it signs. */
export type StubSlot = readonly [name: string, writable: boolean, signer: boolean];
export type Stub = { name: string; discriminator: number; slots: readonly StubSlot[]; args: Layout | null };

const TABLE: readonly (readonly [string, number, string, string])[] = [
  [
    "CreditsSet",
    33,
    "authority:ws config credits:w systemProgram",
    "creator:pubkey loaf:u16 batch:u16 bakery:u16 level:u8 expires_at:i64 expected_revision:u32",
  ],
  ["CreditsClose", 34, "authority:s config credits:w rentPayer:w", ""],
  [
    "UserOpenWithCredit",
    35,
    "creator:ws config:w credits:w campaign:w vault:w question:w metricAccount solUsdPrice systemProgram",
    "id:u64 tier:u8 kind:u8 direction:u8 feed_id:bytes32 target:i128 deadline_at:i64 epoch:u64 expected_params_version:u32 co_creator:pubkey co_creator_share_bps:u16",
  ],
  [
    "HouseOpenCampaign",
    36,
    "opener:ws config campaign:w vault:w question:w metricAccount solUsdPrice systemProgram",
    "id:u64 kind:u8 direction:u8 feed_id:bytes32 target:i128 deadline_at:i64 epoch:u64 expected_params_version:u32",
  ],
  ["CreatorCancelCampaign", 37, "canceller:s config:w campaign:w", ""],
  [
    "SponsorAddPrize",
    38,
    "sponsor:ws config campaign:w vault:w prizeSponsor:w feeVault:w solUsdPrice systemProgram",
    "usd:u64 max_lamports:u64 expected_params_version:u32",
  ],
  ["SettleSponsorPrize", 39, "prizeSponsor:w campaign:w vault:w sponsor:w", ""],
  [
    "SeederJoinCampaign",
    40,
    "seeder:ws config campaign:w vault:w entry:w metricAccount join:w solUsdPrice systemProgram",
    "side:u8 usd:u64 max_lamports:u64 min_return_bps:u32 expected_entry_total:u64 expected_params_version:u32",
  ],
  ["VoucherLoad", 41, "loader:ws config voucher:w systemProgram", "baker:pubkey lamports:u64 nonce:u64"],
  [
    "UserJoinWithVoucher",
    42,
    "baker:ws config campaign:w vault:w entry:w metricAccount join:w solUsdPrice voucher:w loader:w systemProgram",
    "side:u8 min_return_bps:u32 expected_entry_total:u64 max_turbo_lamports:u64",
  ],
  ["VoucherReclaim", 43, "voucher:w loader:w", ""],
  ["AdminSetUsdc", 44, "admin:ws config:w usdcMint feeVault feeVaultToken:w tokenProgram systemProgram", ""],
  ["FornadaCreate", 45, "opener:ws config fornada:w systemProgram", "id:u64"],
  ["FornadaBuyTicket", 46, "baker:ws config fornada:w ticket:w systemProgram", "picks:bytes5 stake:u64"],
  ["FornadaSettle", 47, "fornada:w", ""],
  ["FornadaSettleTicket", 48, "ticket:w fornada:w baker:w", ""],
  ["FornadaClose", 49, "fornada:w rentPayer:w", ""],
];

const fieldType = (type: string): FieldType =>
  type.startsWith("bytes") ? { bytes: Number(type.slice(5)) } : (type as FieldType);

export const STUBS: readonly Stub[] = TABLE.map(([name, discriminator, slots, args]) => ({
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
  args:
    args === ""
      ? null
      : args.split(" ").map((field) => {
          const [fieldName, type] = field.split(":");
          return [fieldName, fieldType(type)] as const;
        }),
}));

/** Where a test's builder points each named slot: the signer, and the accounts its fixtures derive from it. */
export async function stubAddresses(who: Address, campaignId = 7n): Promise<Record<string, Address>> {
  const campaign = await P.campaignPda(campaignId);
  const fornada = await P.fornadaPda(campaignId);
  const signers = ["authority", "creator", "opener", "canceller", "sponsor", "seeder", "loader", "baker", "admin"];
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
  const found = STUBS.find((s) => s.name === name);
  if (!found) throw new Error(`no stub ${name}`);
  return found;
};
