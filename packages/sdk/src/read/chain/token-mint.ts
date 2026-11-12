/**
 * Purpose: whether an account is a token mint, classic SPL Token or Token-2022, by its owner, then its layout: the
 *          classic 82 bytes initialized (`is_initialized` at 45), or a Token-2022 mint with extensions, whose account
 *          type at 165 says "mint", and never the 355-byte multisig (the security review, L4: its signer keys can put
 *          those bytes anywhere). The icon service (services/icons) asks it before it reads a mint's metadata, so a
 *          request can name only a mint and never a URL or another account (Sprint 43 §7.2, item 4). No rule of the
 *          program depends on it.
 * Version: 0.1.1 (the security review: the multisig length refused; 0.1.0, the check)
 * Sprint:  43 (the token beside its ticker)
 */
import { SPL_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "../constants";

/** The classic mint's length, and where its `is_initialized` byte sits. */
export const MINT_LEN = 82;
const INITIALIZED_AT = 45;
/** A Token-2022 account with extensions: its account type at 165, 1 for a mint. */
const ACCOUNT_TYPE_AT = 165;
const ACCOUNT_TYPE_MINT = 1;
/** `Multisig::LEN`: never a mint, whatever its bytes say (spl-token-2022's own unpack refuses it the same way). */
const MULTISIG_LEN = 355;

/** True when `account` is an initialized mint of the classic SPL Token program or of Token-2022. */
export function isMintAccount(account: { owner: string; data: Uint8Array } | null): boolean {
  if (!account) return false;
  const { owner, data } = account;
  if (owner !== SPL_TOKEN_PROGRAM_ID && owner !== TOKEN_2022_PROGRAM_ID) return false;
  if (data.length < MINT_LEN || data[INITIALIZED_AT] !== 1) return false;
  if (data.length === MINT_LEN) return true;
  if (data.length === MULTISIG_LEN) return false;
  return (
    owner === TOKEN_2022_PROGRAM_ID && data.length > ACCOUNT_TYPE_AT && data[ACCOUNT_TYPE_AT] === ACCOUNT_TYPE_MINT
  );
}
