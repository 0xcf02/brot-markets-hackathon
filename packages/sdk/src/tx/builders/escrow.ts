/**
 * Purpose: `escrow_release` (instruction 50, Sprint 29b; V5-PROGRAM-SPEC 1.0.6 sections 4.3 and 5.13), built by the
 *          Codama client with every program address derived here: any wallet pays an escrow's whole balance to its
 *          recipient's own ATA once that ATA can take it, and closes the escrow with its rent back to the fee vault.
 * Version: 0.0.1
 * Sprint:  29b (USDC: the escrow, the co-creator's full split and a changeable mint)
 *
 * An escrow holds a USDC payout whose recipient's ATA was frozen or no longer the recipient's when the payout ran; it is
 * the PDA `["escrow", source, recipient]`, the source the campaign or the voucher. The builder takes only those two and
 * the mint: the program pays the recipient's ATA and nothing else, and refuses until that ATA is usable.
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import { getEscrowReleaseInstruction } from "../../idl/generated/instructions";
import { SPL_TOKEN_PROGRAM_ID } from "../../read/constants";
import { escrowAddress, feeVaultAddress } from "../../read/pdas";
import { ataAddress } from "./token-tail";

/**
 * `escrow_release`: `recipient`'s escrow of `source` (a campaign or a voucher) in `mint`, paid to its ATA by any wallet.
 * Sprint 29b's review: with `signer` (the recipient itself, signing as the fee payer) and `to`, paid instead to that
 * token account of `mint` the recipient owns, so an ATA given away strands nothing.
 */
export async function buildEscrowRelease(a: {
  source: Address;
  recipient: Address;
  mint: Address;
  signer?: TransactionSigner;
  to?: Address;
}): Promise<Instruction> {
  if (a.signer && a.signer.address !== a.recipient)
    throw new RangeError("only the recipient signs its escrow's release");
  const ix = getEscrowReleaseInstruction({
    escrow: await escrowAddress(a.source, a.recipient, a.mint),
    source: a.source,
    recipient: a.recipient,
    recipientToken: a.signer && a.to ? a.to : await ataAddress(a.recipient, a.mint),
    mint: a.mint,
    feeVault: await feeVaultAddress(),
    tokenProgram: SPL_TOKEN_PROGRAM_ID,
  });
  if (!a.signer) return ix;
  const signer = { address: a.recipient, role: AccountRole.WRITABLE_SIGNER, signer: a.signer };
  return { ...ix, accounts: ix.accounts.map((m, i) => (i === 2 ? signer : m)) };
}
