/**
 * Purpose: an SPL Token account read by its pinned offsets (the classic Token program's 165-byte layout), owner first:
 *          its mint, its owner, its amount and its state (initialized or frozen). The A-3 preparation of a USDC opening
 *          and join reads the payer's ATA and the campaign's token vault with it (Sprint 37b); a screen reads a
 *          recipient's escrow (Sprint 29b) the same way.
 * Version: 0.0.1
 * Sprint:  37b (the SDK and the site in USDC, switched off)
 */
import { getAddressDecoder, type Address } from "@solana/kit";

import { SPL_TOKEN_PROGRAM_ID } from "../constants";

/** A token account's length under the classic SPL Token program. */
export const TOKEN_ACCOUNT_LEN = 165;

export type TokenAccountState = "initialized" | "frozen";

export type TokenAccount = { mint: Address; owner: Address; amount: bigint; state: TokenAccountState };

/**
 * The token account in `account`, or `null` when it does not exist, is not the classic SPL Token program's, is not a
 * token account's length, or is not initialized (a closed or never-opened account takes no payout).
 */
export function decodeTokenAccount(account: { owner: string; data: Uint8Array } | null): TokenAccount | null {
  if (!account || account.owner !== SPL_TOKEN_PROGRAM_ID || account.data.length !== TOKEN_ACCOUNT_LEN) return null;
  const d = account.data;
  const state = d[108];
  if (state !== 1 && state !== 2) return null;
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const key = getAddressDecoder();
  return {
    mint: key.decode(d.subarray(0, 32)),
    owner: key.decode(d.subarray(32, 64)),
    amount: view.getBigUint64(64, true),
    state: state === 2 ? "frozen" : "initialized",
  };
}

/** Why a payer's token account cannot pay `need` units of `mint`, or `null` when it can. */
export type FundsProblem = "NoTokenAccount" | "TokenAccountFrozen" | "WrongMint" | "NotEnoughUnits";

export function fundsProblem(token: TokenAccount | null, mint: Address, need: bigint): FundsProblem | null {
  if (token === null) return "NoTokenAccount";
  if (token.mint !== mint) return "WrongMint";
  if (token.state === "frozen") return "TokenAccountFrozen";
  return token.amount < need ? "NotEnoughUnits" : null;
}
