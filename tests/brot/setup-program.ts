/**
 * Purpose: a world that loads other program bytes than the SBF build, and records every account it touches, for the
 *          regression proof's synthetic layer (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint 45's fix round): inside
 *          `withProgram`, `createWorld` (./setup.ts) loads the given bytes (the deployed ELF), and every transaction's
 *          accounts, every account written and every airdrop of that world are added to `touched`, so its state can be
 *          copied into a world running the new build. Outside it, nothing changes.
 * Version: 0.1.0
 * Sprint:  45 (the fix round)
 */
import { getCompiledTransactionMessageDecoder, type Address } from "@solana/kit";

import * as P from "./program";
import type { Client } from "./setup";

let loading: { bytes: Uint8Array; touched: Set<string> } | null = null;

/** Runs `make` with every world it creates loading `bytes` and recording into `touched`. */
export async function withProgram<T>(bytes: Uint8Array, touched: Set<string>, make: () => Promise<T>): Promise<T> {
  loading = { bytes, touched };
  try {
    return await make();
  } finally {
    loading = null;
  }
}

/** Called by `createWorld`: loads the bytes `withProgram` names and records the world's accounts; false outside it. */
export function loadOverride(client: Client): boolean {
  if (!loading) return false;
  const { bytes, touched } = loading;
  client.svm.addProgram(P.PROGRAM_ID, bytes);
  const svm = client.svm as unknown as Record<string, (...args: any[]) => unknown>;
  const wrap = (method: string, seen: (...args: any[]) => Iterable<string>) => {
    const original = svm[method]!.bind(client.svm);
    svm[method] = (...args: any[]) => {
      for (const address of seen(...args)) touched.add(address);
      return original(...args);
    };
  };
  wrap("sendTransaction", (tx: { messageBytes: Uint8Array }) =>
    getCompiledTransactionMessageDecoder().decode(tx.messageBytes).staticAccounts.map(String),
  );
  wrap("setAccount", (account: { address: Address }) => [account.address]);
  wrap("airdrop", (address: Address) => [address]);
  return true;
}
