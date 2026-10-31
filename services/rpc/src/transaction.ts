/**
 * Purpose: what a transaction may hold to pass brot-rpc (TP §3.5; Sprint 08): sendTransaction and simulateTransaction
 *          carry a base64 wire transaction whose every top-level instruction belongs to this program, to ComputeBudget
 *          or to Lighthouse, the wallet-assertion program a wallet may add (the System Program appears otherwise only
 *          as the program's own CPI); a program id taken from a lookup table is refused. Since Sprint 37 (lane s37c)
 *          two more, each once and in its exact shape (shapes.ts): a co-created opening's leading System
 *          `AdvanceNonceAccount`, and the payer's own USDC account (`CreateIdempotent`) of a mint the relay carries.
 *          And whether the transaction joins or opens a campaign, which the country gate reads (K-11): a sealed entry
 *          (Sprint 15) is a join with a sponsor's money, gated as one. Nothing is signed or sent here.
 * Version: 0.2.0 (Sprint 37 lane s37c: the nonce advance and the USDC account; async for their derivations)
 * Sprint:  08 (indexer, API, relay and points); 15 (lane L15: the sealed entry is gated); 37 (lane s37c)
 */
import { getBase64Encoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";
import {
  ATA_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  INSTRUCTION_DISCRIMINATOR,
  LIGHTHOUSE_PROGRAM_ID,
  PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
} from "@brot/sdk/read";

import { ataProblem, nonceProblem, type Message } from "./shapes";

export type TransactionCheck = { ok: true; joinsOrOpens: boolean } | { ok: false; reason: string };

const ALSO_CARRIED = new Set<string>([COMPUTE_BUDGET_PROGRAM_ID, LIGHTHOUSE_PROGRAM_ID]);
const GATED = new Set<number>([
  INSTRUCTION_DISCRIMINATOR.userOpenCampaign,
  INSTRUCTION_DISCRIMINATOR.userJoinCampaign,
  INSTRUCTION_DISCRIMINATOR.sponsorJoinCampaign,
]);
const NONE: ReadonlySet<string> = new Set();

function decode(base64: string): Message | null {
  try {
    const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(base64));
    const message = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
    const instructions = ("instructions" in message ? message.instructions : []) as Message["instructions"];
    return { accounts: message.staticAccounts, header: message.header, instructions };
  } catch {
    return null;
  }
}

/** `usdcMints`: the mints whose USDC account a payer may open through the relay (`RELAY_USDC_MINTS`); none by default. */
export async function checkTransaction(
  base64: string,
  usdcMints: ReadonlySet<string> = NONE,
): Promise<TransactionCheck> {
  const message = decode(base64);
  if (message === null) return { ok: false, reason: "not a transaction" };
  if (message.instructions.length === 0) return { ok: false, reason: "a transaction with no instruction" };
  let joinsOrOpens = false;
  const seen = { system: 0, ata: 0 };
  for (const [position, ix] of message.instructions.entries()) {
    const program = message.accounts[ix.programAddressIndex];
    if (program === undefined) return { ok: false, reason: "a program named through a lookup table" };
    if (program === PROGRAM_ID) {
      if (GATED.has(ix.data?.[0] ?? -1)) joinsOrOpens = true;
      continue;
    }
    if (ALSO_CARRIED.has(program)) continue;
    let problem: string | null = "a program the relay does not carry";
    if (program === SYSTEM_PROGRAM_ID)
      problem = ++seen.system > 1 ? "a second System instruction" : await nonceProblem(message, position);
    else if (program === ATA_PROGRAM_ID)
      problem = ++seen.ata > 1 ? "a second token account creation" : await ataProblem(message, position, usdcMints);
    if (problem !== null) return { ok: false, reason: problem };
  }
  return { ok: true, joinsOrOpens };
}
