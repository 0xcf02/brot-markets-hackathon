/**
 * Purpose: the token tail of a USDC campaign's money move (V5-PROGRAM-SPEC section 5.13, Sprint 29): the accounts
 *          every builder appends after an instruction's own when the campaign's currency is USDC, in the program's
 *          order: the SPL Token program, the USDC mint, the token vault, then the instruction's own token accounts
 *          (a payer's or a recipient's ATA, the fee vault's, a voucher's or a SealedFee's). A SOL move takes none.
 * Version: 0.0.2 (Sprint 29b: the fee vault's token account per mint, the escrow slots)
 * Sprint:  29 (USDC and co-creators, switched off); 29b
 *
 * A recipient is paid only to its own ATA: the program holds a payout back (`PayoutReserved`) while that ATA is closed
 * or never opened, and since Sprint 29b moves it into the recipient's escrow when the ATA is frozen or no longer the
 * recipient's, given the escrow slots (`escrowSlots`), which the caller passes after reading the ATA.
 */
import {
  AccountRole,
  getAddressEncoder,
  getProgramDerivedAddress,
  type Address,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";

import { SPL_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "../../read/constants";
import { ATA_PROGRAM_ID } from "../../read/constants-v1";
import { escrowAddress, feeVaultAddress, feeVaultTokenAddress, vaultTokenAddress } from "../../read/pdas";

/**
 * What a USDC builder needs: the mint of the campaign or voucher it moves (the one its token vault holds); for a new
 * opening or voucher, the config's (`GlobalConfig.usdc_mint`). Since Sprint 29b the config's mint can change, and a
 * campaign keeps its own.
 */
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

/** The fee vault's token account for `mint`, `["fee_vault_token", mint]` (per mint since Sprint 29b). */
export const feeVaultToken = (mint: Address): Promise<Address> => feeVaultTokenAddress(mint);

/**
 * The escrow slots after a payout's token tail (Sprint 29b): the System Program, the fee vault (which advances an
 * escrow's rent) and the escrow `["escrow", source, recipient, mint]` of each recipient in `recipients`, in the order
 * the program pays them; none when no recipient's ATA is frozen or given away.
 */
export async function escrowSlots(source: Address, mint: Address, recipients: readonly Address[]): Promise<Meta[]> {
  if (recipients.length === 0) return [];
  const escrows = await Promise.all(recipients.map((recipient) => escrowAddress(source, recipient, mint)));
  return [ro(SYSTEM_PROGRAM_ID), rw(await feeVaultAddress()), ...escrows.map(rw)];
}
/** A voucher's or a SealedFee's token account, `["vault_token", holder]`. */
export const heldToken = (holder: Address): Promise<Address> => vaultTokenAddress(holder);

/**
 * 37b's fix round [FD 2026-10-31, Ronaldo]: `owner` opens its own USDC account of `mint` and pays its rent (the
 * Associated Token Account program's `CreateIdempotent`), so a payout held for a missing account can follow. The keeper
 * never opens a winner's account. The summary trusts it only when the path asks (`allow: "ata"`).
 */
export async function buildOpenUsdcAccount(a: { owner: TransactionSigner; mint: Address }): Promise<Instruction> {
  return {
    programAddress: ATA_PROGRAM_ID,
    accounts: [
      { address: a.owner.address, role: AccountRole.WRITABLE_SIGNER, signer: a.owner } as Meta,
      rw(await ataAddress(a.owner.address, a.mint)),
      ro(a.owner.address),
      ro(a.mint),
      ro(SYSTEM_PROGRAM_ID),
      ro(SPL_TOKEN_PROGRAM_ID),
    ],
    data: new Uint8Array([1]),
  };
}
