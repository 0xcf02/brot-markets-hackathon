/**
 * Purpose: what the keeper reads in an SPL token account before a USDC move (V5-PROGRAM-SPEC 1.0.10 §5.13; Sprint 37,
 *          lane s37a), pure: a recipient's ATA as the program's own `token/payee.rs` reads it (usable, the reserve for a
 *          closed or never-opened one, the escrow for a frozen or given-away one), a program token account's mint (a
 *          campaign's or a voucher's `["vault_token", holder]` holds the mint it opened or was loaded with) and an
 *          escrow's state. The owner is checked before any byte is read.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a: the services in USDC, behind the switch)
 */
import { getAddressDecoder, type Address } from "@solana/kit";
import { SPL_TOKEN_PROGRAM_ID } from "@brot/sdk/read";

/** An account as the keeper's batched read returns it (chain.ts's `Held`, without the address). */
export type TokenHeld = { owner: string; data: Uint8Array; lamports: bigint } | null;

/** A token account's length, and its `state` byte when initialized and when frozen (spl-token's layout). */
export const TOKEN_ACCOUNT_LEN = 165;
const INITIALIZED = 1;
const FROZEN = 2;

export type Payee = "usable" | "reserve" | "escrow";

const decoder = getAddressDecoder();
const isToken = (held: TokenHeld): held is NonNullable<TokenHeld> =>
  held !== null && held.owner === SPL_TOKEN_PROGRAM_ID && held.data.length === TOKEN_ACCOUNT_LEN;
const keyAt = (data: Uint8Array, offset: number) => decoder.decode(data.slice(offset, offset + 32));

/** The mint a token account holds, or `null` when it is not an SPL token account. */
export const mintOf = (held: TokenHeld): Address | null => (isToken(held) ? keyAt(held.data, 0) : null);

/** The owner a token account names (bytes 32..64), or `null`. */
export const tokenOwnerOf = (held: TokenHeld): Address | null => (isToken(held) ? keyAt(held.data, 32) : null);

/** The units a token account holds, 0 when it is not one. */
export const unitsOf = (held: TokenHeld): bigint =>
  isToken(held) ? new DataView(held.data.buffer, held.data.byteOffset).getBigUint64(64, true) : 0n;

/** How `wallet` can be paid `mint` through its ATA, `held` as read at the ATA's address (payee.rs's rule). */
export function payeeOf(held: TokenHeld, wallet: Address, mint: Address): Payee {
  if (!isToken(held) || keyAt(held.data, 0) !== mint) return "reserve";
  const state = held.data[108];
  if (state === INITIALIZED && keyAt(held.data, 32) === wallet) return "usable";
  return state === INITIALIZED || state === FROZEN ? "escrow" : "reserve";
}

/** An escrow at `escrow` that `escrow_release` can pay out: a token account of `mint` owning itself, not frozen. */
export const escrowOpen = (held: TokenHeld, escrow: Address, mint: Address): boolean =>
  isToken(held) && keyAt(held.data, 0) === mint && keyAt(held.data, 32) === escrow && held.data[108] === INITIALIZED;
