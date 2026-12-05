/**
 * Purpose: a fake RPC for the keeper's landing path (Sprint 47's fix round, lane qs), where no binary can run the
 *          instructions (Pyth's and Wormhole's programs are not in LiteSVM): every transaction simulates and lands,
 *          except one whose bytes hold a refused byte pattern (an instruction's discriminator), which fails its
 *          simulation; every send is recorded with its bytes. Enough for `landSteps` and the SDK's `simulate`.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { createNoopSigner, generateKeyPairSigner, type TransactionSigner } from "@solana/kit";

import type { LandingContext } from "../../src/landing";

const has = (bytes: Uint8Array, pattern: Uint8Array) => {
  outer: for (let i = 0; i + pattern.length <= bytes.length; i++) {
    for (let j = 0; j < pattern.length; j++) if (bytes[i + j] !== pattern[j]) continue outer;
    return true;
  }
  return false;
};

/** A `getProgramAccounts` row: the address and its bytes (base64, as a node answers). */
export const row = (pubkey: string, data: Uint8Array, owner = "11111111111111111111111111111111") => ({
  pubkey,
  account: { owner, data: [Buffer.from(data).toString("base64"), "base64"], lamports: 1n },
});

export function fakeLanding(
  refuse: Uint8Array[] = [],
  payer?: TransactionSigner,
  programs: Map<string, ReturnType<typeof row>[] | Error> = new Map(),
  /** The program error code a refused simulation answers with (6346 is `RecordOutOfWindow`). */
  code = 1n,
) {
  const sent: Uint8Array[] = [];
  const simulated: Uint8Array[] = [];
  const answer = <T>(value: T) => ({ send: async () => value });
  /** Accounts `getMultipleAccounts` answers (owner and bytes by address); the others are null. `reads` counts its calls. */
  const held = new Map<string, { owner: string; data: Uint8Array }>();
  let reads = 0;
  const rpc = {
    getMultipleAccounts: (addresses: string[]) => {
      reads++;
      const value = addresses.map((a) => {
        const h = held.get(String(a));
        return h ? { owner: h.owner, data: [Buffer.from(h.data).toString("base64"), "base64"], lamports: 1n } : null;
      });
      return answer({ context: { slot: 1n }, value });
    },
    getProgramAccounts: (program: string) => ({
      send: async () => {
        const listed = programs.get(program) ?? [];
        if (listed instanceof Error) throw listed;
        return listed;
      },
    }),
    getLatestBlockhash: () =>
      answer({ value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1_000n } }),
    simulateTransaction: (wire: string) => {
      const bytes = Uint8Array.from(Buffer.from(wire, "base64"));
      simulated.push(bytes);
      const refused = refuse.some((p) => has(bytes, p));
      const err = refused ? { InstructionError: [0n, { Custom: code }] } : null;
      return answer({ context: { slot: 1n }, value: { err, logs: [], unitsConsumed: 5_000n, innerInstructions: [] } });
    },
    getRecentPrioritizationFees: () => answer([]),
    sendTransaction: (wire: string) => {
      sent.push(Uint8Array.from(Buffer.from(wire, "base64")));
      return answer("sig");
    },
    getSignatureStatuses: () => answer({ value: [{ confirmationStatus: "confirmed", err: null }] }),
    getBlockHeight: () => answer(1n),
  };
  const landing = async (): Promise<LandingContext> => ({
    rpc: rpc as never,
    payer: payer ?? (await generateKeyPairSigner()),
    dryRun: false,
    fees: { floor: 0n, ceiling: 1_000n, maxLamports: 1_000n },
    batchMax: 10,
    timing: { rebroadcastMs: 0, maxWaitMs: 1_000 },
  });
  /** How many sent (or simulated) transactions hold `pattern`. */
  const count = (list: Uint8Array[], pattern: Uint8Array) => list.filter((b) => has(b, pattern)).length;
  return { landing, sent, simulated, count, noop: createNoopSigner, held, reads: () => reads };
}
