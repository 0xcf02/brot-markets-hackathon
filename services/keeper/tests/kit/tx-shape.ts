/**
 * Purpose: a transaction's instructions in one comparable form, for the keeper's contract tests (Sprint 47, lane qs):
 *          each instruction's program, data (hex) and accounts with their signer and writable flags as the message's
 *          header gives them, read from a captured `getTransaction` (`json`) answer or from a message kit compiles from
 *          the keeper's own instructions. Both merge an account's flags across the whole transaction, so the two
 *          forms compare equal exactly when the keeper would send what the captured poster sent.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compileTransactionMessage,
  createNoopSigner,
  getBase58Encoder,
  type Address,
  type Instruction,
} from "@solana/kit";

import { messageWith } from "../../src/send";

export type Shaped = {
  program: string;
  data: string;
  accounts: { address: string; signer: boolean; writable: boolean }[];
};

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

type Header = { numRequiredSignatures: number; numReadonlySignedAccounts: number; numReadonlyUnsignedAccounts: number };
function flags(header: Header, count: number) {
  return (i: number) => {
    const signer = i < header.numRequiredSignatures;
    const writable = signer
      ? i < header.numRequiredSignatures - header.numReadonlySignedAccounts
      : i < count - header.numReadonlyUnsignedAccounts;
    return { signer, writable };
  };
}

export const CAKE_TX = join(import.meta.dir, "../fixtures/cake-tx");

/** A captured transaction's answer (`{ result }`). */
export const capturedTx = (name: string) => JSON.parse(readFileSync(join(CAKE_TX, name), "utf8")).result;

/** The captured transaction's instructions, shaped. */
export function capturedShape(name: string): Shaped[] {
  const tx = capturedTx(name);
  const keys: string[] = tx.transaction.message.accountKeys;
  const of = flags(tx.transaction.message.header, keys.length);
  return tx.transaction.message.instructions.map(
    (ix: { programIdIndex: number; accounts: number[]; data: string }) => ({
      program: keys[ix.programIdIndex]!,
      data: hex(new Uint8Array(getBase58Encoder().encode(ix.data))),
      accounts: ix.accounts.map((a) => ({ address: keys[a]!, ...of(a) })),
    }),
  );
}

/** The raw data of a captured instruction. */
export const capturedData = (name: string, index: number) =>
  new Uint8Array(getBase58Encoder().encode(capturedTx(name).transaction.message.instructions[index].data));

/** The keeper's instructions compiled with `payer` as the fee payer, shaped. */
export function compiledShape(payer: Address, ixs: Instruction[]): Shaped[] {
  const lifetime = { blockhash: "11111111111111111111111111111111" as never, lastValidBlockHeight: 0n };
  const compiled = compileTransactionMessage(messageWith(createNoopSigner(payer), ixs, lifetime));
  const keys = compiled.staticAccounts.map(String);
  const h = compiled.header;
  const of = flags(
    {
      numRequiredSignatures: h.numSignerAccounts,
      numReadonlySignedAccounts: h.numReadonlySignerAccounts,
      numReadonlyUnsignedAccounts: h.numReadonlyNonSignerAccounts,
    },
    keys.length,
  );
  type CompiledIx = { programAddressIndex: number; accountIndices?: number[]; data?: Uint8Array };
  return (compiled as unknown as { instructions: CompiledIx[] }).instructions.map((ix) => ({
    program: keys[ix.programAddressIndex]!,
    data: hex(new Uint8Array(ix.data ?? [])),
    accounts: (ix.accountIndices ?? []).map((a) => ({ address: keys[a]!, ...of(a) })),
  }));
}
