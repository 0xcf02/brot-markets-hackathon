/**
 * Purpose: the durable nonce of a co-created opening (V5-PROGRAM-SPEC section 5.14, path B; Sprint 37b): a project that
 *          opens a campaign naming a KOL as co-creator signs first and hands the half-signed transaction to the KOL
 *          with no server between them, which takes longer than a blockhash lives (about a minute). So the opening
 *          lives on a nonce account of the creator's own, at `createWithSeed(creator, "brot-cosign", System)`, its
 *          authority the creator: created once (its rent the creator's, back when it is withdrawn), advanced to
 *          retire a proposal, withdrawn to close it. The System Program's own instructions, encoded here by hand.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening on the site, switched off)
 *
 * One nonce per creator: the transaction signed on it stays valid until the nonce advances, so a new proposal first
 * advances it (`buildNonceAdvance`), and any earlier half-signed proposal can then never land.
 */
import {
  AccountRole,
  address,
  createAddressWithSeed,
  getAddressEncoder,
  getBase58Decoder,
  getU32Encoder,
  getU64Encoder,
  type AccountSignerMeta,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";

import { SYSTEM_PROGRAM_ID } from "../read/constants";
import type { RawAccount } from "../read/accounts";

/** The seed of a creator's co-signing nonce account. */
export const COSIGN_NONCE_SEED = "brot-cosign";
/** A nonce account's size. */
export const NONCE_ACCOUNT_LEN = 80;
export const RECENT_BLOCKHASHES_SYSVAR = address("SysvarRecentB1ockHashes11111111111111111111");
export const RENT_SYSVAR = address("SysvarRent111111111111111111111111111111111");
/** The System Program's instruction indexes this file encodes. */
export const SYSTEM_IX = { createAccountWithSeed: 3, advanceNonce: 4, withdrawNonce: 5, initializeNonce: 6 } as const;

const u32 = (n: number) => getU32Encoder().encode(n) as Uint8Array;
const u64 = (n: bigint) => getU64Encoder().encode(n) as Uint8Array;
const key = (at: Address) => getAddressEncoder().encode(at) as Uint8Array;
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
};
const seedBytes = () => Uint8Array.from(COSIGN_NONCE_SEED, (c) => c.charCodeAt(0));

/** The nonce's authority slot: the creator, signing read-only. */
const authorityOf = (creator: TransactionSigner): AccountSignerMeta => ({
  address: creator.address,
  role: AccountRole.READONLY_SIGNER,
  signer: creator,
});

/** The creator's co-signing nonce account. */
export const cosignNonceAddress = (creator: Address): Promise<Address> =>
  createAddressWithSeed({ baseAddress: creator, programAddress: SYSTEM_PROGRAM_ID, seed: COSIGN_NONCE_SEED });

/** The nonce account, created with seed from the creator's wallet and initialized with the creator as authority. */
export async function buildNonceCreate(a: { creator: TransactionSigner; rent: bigint }): Promise<Instruction[]> {
  const nonce = await cosignNonceAddress(a.creator.address);
  const seed = seedBytes();
  const create = join(
    u32(SYSTEM_IX.createAccountWithSeed),
    key(a.creator.address),
    u64(BigInt(seed.length)),
    seed,
    u64(a.rent),
    u64(BigInt(NONCE_ACCOUNT_LEN)),
    key(SYSTEM_PROGRAM_ID),
  );
  const payer = { address: a.creator.address, role: AccountRole.WRITABLE_SIGNER, signer: a.creator };
  return [
    {
      programAddress: SYSTEM_PROGRAM_ID,
      accounts: [payer, { address: nonce, role: AccountRole.WRITABLE }],
      data: create,
    },
    {
      programAddress: SYSTEM_PROGRAM_ID,
      accounts: [
        { address: nonce, role: AccountRole.WRITABLE },
        { address: RECENT_BLOCKHASHES_SYSVAR, role: AccountRole.READONLY },
        { address: RENT_SYSVAR, role: AccountRole.READONLY },
      ],
      data: join(u32(SYSTEM_IX.initializeNonce), key(a.creator.address)),
    },
  ];
}

/** Advances the creator's nonce: every transaction signed on its value before can no longer land. */
export async function buildNonceAdvance(a: { creator: TransactionSigner }): Promise<Instruction> {
  return {
    programAddress: SYSTEM_PROGRAM_ID,
    accounts: [
      { address: await cosignNonceAddress(a.creator.address), role: AccountRole.WRITABLE },
      { address: RECENT_BLOCKHASHES_SYSVAR, role: AccountRole.READONLY },
      authorityOf(a.creator),
    ],
    data: u32(SYSTEM_IX.advanceNonce),
  };
}

/** Withdraws `lamports` from the creator's nonce to the creator; its whole balance closes it. */
export async function buildNonceWithdraw(a: { creator: TransactionSigner; lamports: bigint }): Promise<Instruction> {
  return {
    programAddress: SYSTEM_PROGRAM_ID,
    accounts: [
      { address: await cosignNonceAddress(a.creator.address), role: AccountRole.WRITABLE },
      { address: a.creator.address, role: AccountRole.WRITABLE },
      { address: RECENT_BLOCKHASHES_SYSVAR, role: AccountRole.READONLY },
      { address: RENT_SYSVAR, role: AccountRole.READONLY },
      authorityOf(a.creator),
    ],
    data: join(u32(SYSTEM_IX.withdrawNonce), u64(a.lamports)),
  };
}

/** A nonce account as stored: its authority and its current value (the blockhash a transaction on it carries). */
export type NonceState = { authority: Address; value: string; lamports?: bigint };

/** Decodes an initialized nonce account (System-owned, 80 bytes, state 1), or `null` for anything else. */
export function decodeNonce(account: RawAccount | null): NonceState | null {
  if (!account || account.owner !== SYSTEM_PROGRAM_ID || account.data.length !== NONCE_ACCOUNT_LEN) return null;
  const view = new DataView(account.data.buffer, account.data.byteOffset, account.data.byteLength);
  if (view.getUint32(4, true) !== 1) return null;
  const decode = getBase58Decoder();
  return {
    authority: decode.decode(account.data.subarray(8, 40)) as Address,
    value: decode.decode(account.data.subarray(40, 72)),
  };
}
