/**
 * Purpose: the instructions of other programs the summary trusts, each only when the path that built the message asks
 *          for it (the fix round of Sprint 37b, red team 2 and diff-audit DA-02), so no ordinary join or act can carry
 *          them: "advance", a co-created opening's nonce advance as its first instruction; "nonce", the co-signing
 *          nonce's own acts in a message that holds nothing else; "ata", opening the fee payer's own USDC account
 *          (the Associated Token Account program's `CreateIdempotent`), so a payout held for a missing account can
 *          follow [FD 2026-10-31, Ronaldo]. Anything else stays an instruction this SDK did not build.
 * Version: 0.0.1
 * Sprint:  37b (the fix round)
 */
import { getAddressEncoder, type Address, type Instruction } from "@solana/kit";

import { SPL_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "../read/constants";
import { ATA_PROGRAM_ID } from "../read/constants-v1";
import { formatSol } from "../read/format";
import { SYSTEM_IX } from "./nonce";
import { describeNonce, type NonceItem } from "./summary-nonce";
import { findPdaSync } from "./summary-vault";

/** What a path asks the summary to trust besides this program's instructions and the compute budget. */
export type Allow = "advance" | "nonce" | "ata";

/** A 165-byte token account's rent at today's rate (6,960 lamports a byte with the 128-byte header): what opening one costs. */
export const TOKEN_ACCOUNT_RENT = 2_039_280n;

const key = (at: string) => getAddressEncoder().encode(at as Address) as Uint8Array;

/** The Associated Token Account program's `CreateIdempotent` for the fee payer's own account, in words. */
function describeAta(ix: Instruction, payer?: Address): NonceItem | null {
  if (ix.programAddress !== ATA_PROGRAM_ID) return null;
  const a = (ix.accounts ?? []).map((m) => m.address as string);
  const data = (ix.data ?? new Uint8Array()) as Uint8Array;
  const owner = a[2];
  const mint = a[3];
  const ata = owner && mint ? findPdaSync([key(owner), key(SPL_TOKEN_PROGRAM_ID), key(mint)], ATA_PROGRAM_ID) : null;
  const ok =
    payer !== undefined &&
    data.length === 1 &&
    data[0] === 1 &&
    a.length === 6 &&
    a[0] === payer &&
    owner === payer &&
    a[1] === ata &&
    a[4] === SYSTEM_PROGRAM_ID &&
    a[5] === SPL_TOKEN_PROGRAM_ID;
  const text = `Open ${owner}'s own USDC account ${a[1]} for mint ${mint}, its rent of about ${formatSol(TOKEN_ACCOUNT_RENT)} SOL paid from the wallet (it stays the wallet's account)`;
  return {
    name: "openTokenAccount",
    trusted: ok,
    text: ok ? text : `${text}: not the fee payer's own account as this SDK builds it, do not sign`,
    lamportsAtMost: TOKEN_ACCOUNT_RENT,
  };
}

/** Another program's instruction the path asked for, in words; `null` for one it did not ask for. */
export function describeAllowed(ix: Instruction, index: number, allow?: Allow, payer?: Address): NonceItem | null {
  if (allow === "ata") return describeAta(ix, payer);
  if (allow === "nonce") return describeNonce(ix, index, payer);
  if (allow !== "advance") return null;
  const data = (ix.data ?? new Uint8Array()) as Uint8Array;
  const isAdvance = ix.programAddress === SYSTEM_PROGRAM_ID && data.length === 4 && data[0] === SYSTEM_IX.advanceNonce;
  return isAdvance ? describeNonce(ix, index, payer) : null;
}

/** "nonce" holds the nonce's acts alone (and the compute budget): why a message mixes them with anything else, or `null`. */
export function allowProblem(names: readonly string[], allow?: Allow): string | null {
  if (allow !== "nonce") return null;
  const own = ["createNonce", "initializeNonce", "advanceNonce", "withdrawNonce", "computeBudget"];
  return names.every((name) => own.includes(name)) ? null : "the co-signing nonce's acts come alone in their message";
}
