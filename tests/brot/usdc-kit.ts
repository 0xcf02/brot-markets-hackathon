/**
 * Purpose: the test kit's USDC (Sprint 29, V5-PROGRAM-SPEC section 5.13): a test mint of six decimals and token
 *          accounts written straight into LiteSVM (never on devnet), a token account frozen or closed in place, the
 *          token balances read back, and `admin_set_usdc` built by hand from the program's slot order.
 * Version: 0.0.2 (Sprint 29b: the fee vault's token account per mint)
 * Sprint:  29 (USDC and co-creators, in the audited code and switched off); 29b
 *
 * The SPL Token program LiteSVM loads runs every `TransferChecked`, `InitializeAccount3` and `CloseAccount` the
 * program makes; only the starting balances are written by hand, so no mint authority signs a test.
 */
import {
  generateKeyPairSigner,
  getAddressDecoder,
  getAddressEncoder,
  getProgramDerivedAddress,
  lamports,
  type Address,
} from "@solana/kit";

import { data, eventSlots, ix, ro, rw, signer } from "./instructions";
import * as P from "./program";
import type { Client, World } from "./setup";

export const SPL_TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" as Address;
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" as Address;
/** The rent of a 165-byte token account and of an 82-byte mint. */
export const TOKEN_RENT = 2_039_280n;
const MINT_RENT = 1_461_600n;
/** `admin_set_usdc`'s discriminator. */
export const ADMIN_SET_USDC = 44;

const key = (a: Address) => getAddressEncoder().encode(a);
export const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL" as Address;

/** `["vault_token", holder]`: a campaign's, a voucher's or a SealedFee's token account (derived here, apart from the SDK). */
export const vaultTokenPda = async (holder: Address) =>
  (await getProgramDerivedAddress({ programAddress: P.PROGRAM_ID, seeds: ["vault_token", key(holder)] }))[0];
/** `["fee_vault_token", mint]`: the fee vault's token account for one mint (Sprint 29b). */
export const feeVaultTokenPda = async (mint: Address) =>
  (await getProgramDerivedAddress({ programAddress: P.PROGRAM_ID, seeds: ["fee_vault_token", key(mint)] }))[0];
/** `owner`'s ATA for `mint`. */
export const ataOf = async (owner: Address, mint: Address) =>
  (await getProgramDerivedAddress({ programAddress: ATA_PROGRAM, seeds: [key(owner), key(SPL_TOKEN), key(mint)] }))[0];

/** A mint's 82 bytes: no authority, `supply`, `decimals`, initialized. */
export function mintBytes(decimals = 6, initialized = 1): Uint8Array {
  const bytes = new Uint8Array(82);
  new DataView(bytes.buffer).setBigUint64(36, 1n << 50n, true);
  bytes[44] = decimals;
  bytes[45] = initialized;
  return bytes;
}

/** Writes a test mint (six decimals unless set) at a fresh address, owned by `owner` (the SPL Token program). */
export async function createMint(client: Client, decimals = 6, owner: Address = SPL_TOKEN): Promise<Address> {
  const mint = (await generateKeyPairSigner()).address;
  const bytes = mintBytes(decimals);
  client.svm.setAccount({
    address: mint,
    data: bytes,
    executable: false,
    lamports: lamports(MINT_RENT),
    programAddress: owner,
    space: 82n,
  });
  return mint;
}

/** A token account's 165 bytes: `mint`, `owner`, `amount`, `state` (1 initialized, 2 frozen). */
export function tokenBytes(mint: Address, owner: Address, amount: bigint, state = 1): Uint8Array {
  const bytes = new Uint8Array(165);
  bytes.set(key(mint), 0);
  bytes.set(key(owner), 32);
  new DataView(bytes.buffer).setBigUint64(64, amount, true);
  bytes[108] = state;
  return bytes;
}

/** Writes a token account of `mint` for `owner` holding `amount` at `at`. */
export function setTokenAccount(client: Client, at: Address, mint: Address, owner: Address, amount: bigint, state = 1) {
  client.svm.setAccount({
    address: at,
    data: tokenBytes(mint, owner, amount, state),
    executable: false,
    lamports: lamports(TOKEN_RENT),
    programAddress: SPL_TOKEN,
    space: 165n,
  });
}

/** The units a token account holds; 0 for an account that does not exist. */
export function tokenBalance(w: { client: Client }, at: Address): bigint {
  const account = w.client.svm.getAccount(at);
  if (!account || !account.exists || account.data.length !== 165) return 0n;
  return new DataView(new Uint8Array(account.data).buffer).getBigUint64(64, true);
}

/** The owner a token account names (bytes 32..64), or `null`. */
export function tokenOwner(w: { client: Client }, at: Address): Address | null {
  const account = w.client.svm.getAccount(at);
  if (!account || !account.exists || account.data.length !== 165) return null;
  return getAddressDecoder().decode(new Uint8Array(account.data).slice(32, 64));
}

/** Freezes (2) or thaws (1) a token account in place, as the mint's freeze authority would. */
export function setTokenState(w: { client: Client }, at: Address, state: number) {
  const account = w.client.svm.getAccount(at);
  if (!account || !account.exists) throw new Error(`no token account at ${at}`);
  const bytes = new Uint8Array(account.data);
  bytes[108] = state;
  w.client.svm.setAccount({ ...account, address: at, data: bytes });
}

/** Closes a token account in place: no data, no lamports, as `CloseAccount` leaves it. */
export function closeTokenAccount(w: { client: Client }, at: Address) {
  w.client.svm.setAccount({
    address: at,
    data: new Uint8Array(),
    executable: false,
    lamports: lamports(0n),
    programAddress: P.SYSTEM_PROGRAM_ID,
    space: 0n,
  });
}

/** `admin_set_usdc` in the program's slot order: the admin pays the fee vault token account's rent. */
export async function setUsdcIx(admin: Parameters<typeof signer>[0], mint: Address, over: { token?: Address } = {}) {
  const accounts = [signer(admin, true), rw(await P.configPda()), ro(mint), ro(await P.feeVaultPda())];
  accounts.push(rw(await feeVaultTokenPda(mint)), ro(over.token ?? SPL_TOKEN));
  accounts.push(ro(P.SYSTEM_PROGRAM_ID), ...eventSlots());
  return ix(accounts, data(ADMIN_SET_USDC));
}

export type UsdcWorld = World & { mint: Address };
