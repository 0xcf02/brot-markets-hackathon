/**
 * Purpose: what the keyed join tests share (Sprint 38): a ready preparation built on Kit's real compile for a wallet as
 *          a no-op signer (so its bytes are a true unsigned transaction), the terms of a join, a POST of them with a
 *          key, and the shapes of a 64-byte secret key and of a seed phrase, which the API must refuse and never echo.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import type { PreparedJoin } from "@brot/sdk/tx";
import {
  AccountRole,
  address,
  appendTransactionMessageInstruction,
  type Address,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getBase58Decoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
} from "@solana/kit";

import { KEY, keyedApi, OPEN, WALLET } from "./keyed-kit";

export const SECRET_SHAPE = getBase58Decoder().decode(new Uint8Array(64).fill(7)); // a 64-byte keypair's shape, base58
export const SEED = "abandon ability able about above absent absorb abstract absurd abuse access accident";

export function ready(wallet: Address): PreparedJoin {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(createNoopSigner(wallet), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: "11111111111111111111111111111111" as Blockhash, lastValidBlockHeight: 99n },
        m,
      ),
    (m) =>
      appendTransactionMessageInstruction(
        { programAddress: address(OPEN), accounts: [{ address: wallet, role: AccountRole.WRITABLE_SIGNER }] },
        m,
      ),
  );
  const summary = {
    trusted: true,
    lines: ["Join YES with 0.1 SOL"],
    feePayer: wallet,
    signatures: 1,
    networkFeeAtMost: 5_000n,
    lamportsAtMost: 100_005_000n,
    unitsAtMost: 0n,
    priorityFeeAtMost: 0n,
    items: [],
  };
  const simulation = {
    ok: true,
    errorCode: null,
    errorName: null,
    errorMessage: null,
    err: null,
    logs: ["Program log: ok"],
    unitsConsumed: 42_000n,
    events: [],
  };
  return {
    ok: true,
    stage: "ready",
    message: message as never,
    transaction: compileTransaction(message),
    check: { ok: true, estimateBps: 13_000n, isFirst: true, expectedEntryTotal: 0n, joinIndex: 0, turbo: 0n },
    expectedEntryTotal: 0n,
    minReturnBps: 12_870,
    summary: summary as never,
    simulation: simulation as never,
    debit: { amount: 100_000_000n, turbo: 0n, rents: 3_000_000n, networkFee: 5_000n, total: 103_005_000n },
  };
}

export const TERMS = { wallet: WALLET, campaign: OPEN, side: "yes", amount: "100000000" };
export const post = (api: ReturnType<typeof keyedApi>, terms: unknown, raw?: string) =>
  api("/api/v1/keyed/joins/prepare", {
    method: "POST",
    key: KEY("a"),
    body: raw ?? JSON.stringify(terms),
    headers: { "content-type": "application/json" },
  });
export const json = async (r: Response) => (await r.json()) as Record<string, any>;
