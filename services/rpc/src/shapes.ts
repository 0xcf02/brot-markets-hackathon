/**
 * Purpose: the two instructions of other programs brot-rpc carries since Sprint 37 (lane s37c;
 *          docs/technical/relay-allowlist.md), each only in its exact shape, everything else about them refused:
 *          a co-created opening's leading System `AdvanceNonceAccount` (V5-PROGRAM-SPEC §5.14, path B; Sprint 37b's
 *          durable nonce): first in the transaction, data `04 00 00 00`, three accounts (the creator's co-signing nonce
 *          `createWithSeed(creator, "brot-cosign", System)`, writable; the RecentBlockhashes sysvar; the creator,
 *          signing), and the creator the one opening's (`user_open_campaign` or `user_open_with_credit`) own; and the
 *          recipient's own USDC account (§5.13; decision 1 of 2026-10-31, the winner opens it): the Associated Token
 *          Account program's `CreateIdempotent` (data `01`), the first instruction after any ComputeBudget ones, six
 *          accounts (the payer, signing and writable, who is the owner; its ATA of the mint; the owner; a mint the relay
 *          is configured with, `RELAY_USDC_MINTS`; the System Program; SPL Token). Pure but for the address
 *          derivations; nothing is signed or sent here, and a refusal names the shape, never the transaction's keys.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { createAddressWithSeed, getAddressEncoder, getProgramDerivedAddress, type Address } from "@solana/kit";
import {
  ATA_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  INSTRUCTION_DISCRIMINATOR,
  PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
} from "@brot/sdk/read";

/**
 * The relay imports the SDK's read half only (.dependency-cruiser.cjs), so it derives these two addresses itself, as
 * the SDK's `cosignNonceAddress` and `ataAddress` do (@brot/sdk/tx; services/rpc/tests/shapes.test.ts compares them).
 */
export const RECENT_BLOCKHASHES_SYSVAR = "SysvarRecentB1ockHashes11111111111111111111";
export const COSIGN_NONCE_SEED = "brot-cosign";
export const cosignNonceAddress = (creator: Address) =>
  createAddressWithSeed({ baseAddress: creator, programAddress: SYSTEM_PROGRAM_ID, seed: COSIGN_NONCE_SEED });
export async function ataAddress(owner: Address, mint: Address): Promise<Address> {
  const key = getAddressEncoder();
  const seeds = [key.encode(owner), key.encode(SPL_TOKEN_PROGRAM_ID), key.encode(mint)];
  return (await getProgramDerivedAddress({ programAddress: ATA_PROGRAM_ID, seeds }))[0];
}

export type Compiled = { programAddressIndex: number; accountIndices?: readonly number[]; data?: Uint8Array };
export type Message = {
  accounts: readonly string[];
  header: { numSignerAccounts: number; numReadonlySignerAccounts: number; numReadonlyNonSignerAccounts: number };
  instructions: readonly Compiled[];
};

const ADVANCE_NONCE = [4, 0, 0, 0];
const CREATE_IDEMPOTENT = [1];
/** `user_open_with_credit`'s discriminant in the IDL (35): the SDK's `INSTRUCTION_DISCRIMINATOR` does not list it. */
export const USER_OPEN_WITH_CREDIT = 35;
/** The two openings that may name a co-creator (spec §5.14); a house opening names none. */
const OPENINGS = new Set<number>([INSTRUCTION_DISCRIMINATOR.userOpenCampaign, USER_OPEN_WITH_CREDIT]);

const isSigner = (m: Message, i: number) => i < m.header.numSignerAccounts;
function isWritable(m: Message, i: number): boolean {
  const signers = m.header.numSignerAccounts;
  if (i < signers) return i < signers - m.header.numReadonlySignerAccounts;
  return i < m.accounts.length - m.header.numReadonlyNonSignerAccounts;
}
const exactly = (data: Uint8Array | undefined, bytes: number[]) =>
  data !== undefined && data.length === bytes.length && bytes.every((b, i) => data[i] === b);
const programOf = (m: Message, ix: Compiled) => m.accounts[ix.programAddressIndex];

/** The creator of the transaction's one opening (its first account); null when it holds none, or more than one. */
function openingCreator(m: Message): string | null {
  const openings = m.instructions.filter((ix) => programOf(m, ix) === PROGRAM_ID && OPENINGS.has(ix.data?.[0] ?? -1));
  if (openings.length !== 1) return null;
  const first = openings[0]!.accountIndices?.[0];
  return first === undefined ? null : (m.accounts[first] ?? null);
}

/** Why the System instruction at `position` is not a co-created opening's leading nonce advance; null when it is. */
export async function nonceProblem(m: Message, position: number): Promise<string | null> {
  if (position !== 0) return "a System instruction that is not the first";
  const ix = m.instructions[0]!;
  if (!exactly(ix.data, ADVANCE_NONCE)) return "a System instruction other than AdvanceNonceAccount";
  const at = ix.accountIndices ?? [];
  if (at.length !== 3) return "a nonce advance of another shape";
  const [nonce, sysvar, authority] = at.map((i) => m.accounts[i]);
  if (sysvar !== RECENT_BLOCKHASHES_SYSVAR) return "a nonce advance of another shape";
  if (!isWritable(m, at[0]!) || !isSigner(m, at[2]!)) return "a nonce advance of another shape";
  const creator = openingCreator(m);
  if (creator === null) return "a nonce advance without one opening";
  if (authority !== creator) return "a nonce whose authority is not the opening's creator";
  if (nonce !== (await cosignNonceAddress(creator as Address))) return "a nonce account other than the creator's";
  return null;
}

/** Why the Associated Token Account instruction at `position` is not the payer's own USDC account; null when it is. */
export async function ataProblem(m: Message, position: number, mints: ReadonlySet<string>): Promise<string | null> {
  const first = m.instructions.findIndex((ix) => programOf(m, ix) !== COMPUTE_BUDGET_PROGRAM_ID);
  if (position !== first) return "a token account creation after another instruction";
  const ix = m.instructions[position]!;
  if (!exactly(ix.data, CREATE_IDEMPOTENT))
    return "an Associated Token Account instruction other than CreateIdempotent";
  const at = ix.accountIndices ?? [];
  if (at.length !== 6) return "a token account creation of another shape";
  const [payer, ata, owner, mint, system, token] = at.map((i) => m.accounts[i]);
  if (payer !== owner) return "a token account created for another owner";
  if (!isSigner(m, at[0]!) || !isWritable(m, at[0]!) || !isWritable(m, at[1]!))
    return "a token account creation of another shape";
  if (system !== SYSTEM_PROGRAM_ID || token !== SPL_TOKEN_PROGRAM_ID)
    return "a token account creation of another shape";
  if (mint === undefined || !mints.has(mint)) return "a token account of a mint the relay does not carry";
  if (ata !== (await ataAddress(owner as Address, mint as Address)))
    return "a token account other than the owner's own";
  return null;
}
