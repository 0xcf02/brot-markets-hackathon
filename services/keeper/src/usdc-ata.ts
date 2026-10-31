/**
 * Purpose: the Associated Token Account program's `CreateIdempotent` (instruction 1), which the keeper sends, paid by its
 *          own wallet, to open a recipient's missing USDC ATA before a payout the program would otherwise hold back
 *          (`PayoutReserved`; Sprint 29's open item 3, red team F5): about 0.002 SOL of rent a recipient, which the
 *          ATA keeps (the recipient's to close). Idempotent: an ATA opened meanwhile by anyone makes it a no-op, so two
 *          keepers never fail on each other. Not the program's instruction: built here from the ATA program's own layout.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";
import { ATA_PROGRAM_ID, SPL_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

/** `CreateIdempotent`'s one byte of data. */
const CREATE_IDEMPOTENT = 1;

/**
 * Opens `owner`'s ATA for `mint`, `payer` paying its rent: accounts [payer (writable, signs as the fee payer), the ATA
 * (writable), the owner, the mint, the System Program, the SPL Token program].
 */
export async function buildCreateAta(payer: Address, owner: Address, mint: Address): Promise<Instruction> {
  return {
    programAddress: ATA_PROGRAM_ID,
    accounts: [
      { address: payer, role: AccountRole.WRITABLE_SIGNER },
      { address: await ataAddress(owner, mint), role: AccountRole.WRITABLE },
      { address: owner, role: AccountRole.READONLY },
      { address: mint, role: AccountRole.READONLY },
      { address: SYSTEM_PROGRAM_ID, role: AccountRole.READONLY },
      { address: SPL_TOKEN_PROGRAM_ID, role: AccountRole.READONLY },
    ],
    data: new Uint8Array([CREATE_IDEMPOTENT]),
  };
}
