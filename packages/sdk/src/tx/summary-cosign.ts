/**
 * Purpose: the second signer of a co-created opening reads the summary too (V5-PROGRAM-SPEC section 5.14, path B;
 *          Sprint 37b): the KOL signs bytes another wallet built and pays for, so its summary says what the creator's
 *          says, and is trusted only when the KOL's own key signs read-only and is not the fee payer: a read-only
 *          signer cannot be debited by any instruction, so nothing leaves the KOL's wallet.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
import type { Address, getCompiledTransactionMessageDecoder } from "@solana/kit";

type Compiled = ReturnType<ReturnType<typeof getCompiledTransactionMessageDecoder>["decode"]>;

/** Why `cosigner` does not sign `compiled` as a read-only signer other than the fee payer, or `null`. */
export function cosignerProblem(compiled: Compiled, cosigner: Address): string | null {
  const { numSignerAccounts, numReadonlySignerAccounts } = compiled.header;
  const at = compiled.staticAccounts.indexOf(cosigner);
  if (at < 0 || at >= numSignerAccounts) return `${cosigner} does not sign this message: do not sign`;
  if (at === 0) return `${cosigner} pays this message's network fee as the co-signer: do not sign`;
  if (at < numSignerAccounts - numReadonlySignerAccounts)
    return `${cosigner} signs as a writable account, so the message could move its SOL: do not sign`;
  return null;
}

/** The line a co-signer reads first, once its signature is read-only. */
export const cosignerLine = (cosigner: Address, payer: Address): string =>
  `You sign as ${cosigner}, read-only: nothing can leave your wallet; ${payer} pays what this message costs`;
