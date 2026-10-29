/**
 * Purpose: the token tail of a USDC campaign's money move (V5-PROGRAM-SPEC section 5.13, Sprint 29): the accounts
 *          every builder appends after an instruction's own when the campaign's currency is USDC, in the program's
 *          order: the SPL Token program, the USDC mint, the token vault, then the instruction's own token accounts
 *          (a payer's or a recipient's ATA, the fee vault's, a voucher's or a SealedFee's). A SOL move takes none.
 * Version: 0.0.1
 * Sprint:  29 (USDC and co-creators, switched off)
 *
 * A recipient's token account defaults to its ATA; the program accepts any token account the recipient owns, and
 * holds a payout back (`PayoutReserved`) while the ATA is closed or frozen, so a caller may pass another one.
 */
import { AccountRole, getAddressEncoder, getProgramDerivedAddress, type Address, type Instruction } from "@solana/kit";

import { SPL_TOKEN_PROGRAM_ID } from "../../read/constants";
import { ATA_PROGRAM_ID } from "../../read/constants-v1";
import { feeVaultTokenAddress, vaultTokenAddress } from "../../read/pdas";

/** What a USDC builder needs: the config's USDC mint (`GlobalConfig.usdc_mint`). */
export type Usdc = { mint: Address };

type Meta = { address: Address; role: AccountRole };
const ro = (address: Address): Meta => ({ address, role: AccountRole.READONLY });
const rw = (address: Address): Meta => ({ address, role: AccountRole.WRITABLE });

/** `owner`'s associated token account for `mint` under the SPL Token program. */
export async function ataAddress(owner: Address, mint: Address): Promise<Address> {
  const key = getAddressEncoder();
  const [ata] = await getProgramDerivedAddress({
    programAddress: ATA_PROGRAM_ID,
    seeds: [key.encode(owner), key.encode(SPL_TOKEN_PROGRAM_ID), key.encode(mint)],
  });
  return ata;
}

/**
 * The tail of a campaign move: the token program, the mint, the campaign's token vault, then `own`, each writable
 * (`null` for none, so a builder can pass its optional slots in place).
 */
export async function campaignTail(usdc: Usdc, campaign: Address, own: readonly Address[]): Promise<Meta[]> {
  return [ro(SPL_TOKEN_PROGRAM_ID), ro(usdc.mint), rw(await vaultTokenAddress(campaign)), ...own.map(rw)];
}

/** The tail of a move that opens no campaign vault (a voucher's, the sweep's): the program, the mint, then `own`. */
export function plainTail(usdc: Usdc, own: readonly Address[]): Meta[] {
  return [ro(SPL_TOKEN_PROGRAM_ID), ro(usdc.mint), ...own.map(rw)];
}

/** `ix` with `extra` after its accounts (the token tail, an opening's co-creator); `ix` itself when there is none. */
export const withAccounts = (ix: Instruction, extra: readonly Meta[]): Instruction =>
  extra.length === 0 ? ix : { ...ix, accounts: [...(ix.accounts ?? []), ...extra] };

/** The fee vault's token account, `["fee_vault_token"]`. */
export const feeVaultToken = (): Promise<Address> => feeVaultTokenAddress();
/** A voucher's or a SealedFee's token account, `["vault_token", holder]`. */
export const heldToken = (holder: Address): Promise<Address> => vaultTokenAddress(holder);
