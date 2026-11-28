/**
 * Purpose: a Kit RPC client served in-process by a LiteSVM world, so the keeper's own code (its batched reads, its
 *          simulations, its sends, its status checks) runs against the program's binary with no port and no cluster.
 *          Answers are written as a node writes them (integers as JSON numbers, which Kit upcasts; errors as
 *          `{ InstructionError: [index, { Custom: code }] }`), then go through Kit's own response transformers.
 *          Landed transactions are recorded in the RPC's shape for `getSignaturesForAddress` and `getTransaction`
 *          (kit/landed-view.ts: since Sprint 48's fix round with their top-level instructions, as a node answers); a
 *          `beforeSend` hook lets a test hold a send (two keepers at once); every method called is counted; the
 *          transport itself is exposed, for a client that takes a URL (Sprint 48).
 *          Since Sprint 50 every transaction the world lands is recorded, not only the keeper's: the world's own
 *          `sendTransaction` is wrapped when the RPC is made.
 * Version: 0.3.0 (Sprint 50: every landed transaction; 0.2.0, Sprint 48: the transport, the top-level instructions; 0.1.0)
 * Sprint:  07 carry-over (the keeper's settlement, tested on LiteSVM); 48; 50
 */
import {
  createSolanaRpcFromTransport,
  getBase58Encoder,
  getBase64Decoder,
  getBase64Encoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
  type Address,
} from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";
import { accountKeysOf, type RpcTransaction, type SolanaRpc } from "@brot/sdk/read";

import type { World } from "../../../../tests/brot/setup";
import { simulationHandlers } from "../../../../tests/sdk/fake-simulate";
import { landedView } from "./landed-view";

type Handler = (params: any[]) => unknown;
export type ChainRpc = {
  rpc: SolanaRpc;
  /** Every method called, in order. */
  calls: string[];
  /** Recent prioritization fees the next calls answer (micro-lamports per unit). */
  setFees(fees: bigint[]): void;
  /**
   * Extra answers for what the world cannot give (a recorded `getBlock`, another program's transaction); a handler
   * that returns `undefined` lets the world answer.
   */
  answer(method: string, handler: Handler): void;
  beforeSend?: (signature: string) => Promise<void>;
  onCall?: (method: string) => void; // Sprint 53's fix round: each method as it is called (the call budget is fed from it, as main.ts's transport feeds it)
  /** The JSON-RPC transport itself, for a test that serves it over HTTP to a client that takes a URL (Sprint 48). */
  transport: (request: { payload: unknown }) => Promise<unknown>;
};

const big = (_: string, v: unknown) => {
  if (typeof v !== "bigint") return v;
  if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`the fake RPC cannot write ${v} as a JSON number`);
  return Number(v);
};
const wire = (value: unknown) => (value === undefined ? null : JSON.parse(JSON.stringify(value, big)));

function accountOf(w: World, at: Address, slice?: { offset: number; length: number }) {
  const account = w.client.svm.getAccount(at);
  if (!account.exists) return null;
  const data = slice
    ? account.data.slice(Number(slice.offset), Number(slice.offset) + Number(slice.length))
    : account.data;
  return {
    data: [getBase64Decoder().decode(data), "base64"],
    executable: account.executable,
    lamports: BigInt(account.lamports),
    owner: account.programAddress,
    rentEpoch: 0n,
    space: BigInt(account.data.length),
  };
}

/** The node's filters: `dataSize`, and `memcmp` (the bytes equal the data at `offset`). */
function matches(data: ArrayLike<number>, filters: any[]): boolean {
  return filters.every((filter) => {
    if ("dataSize" in filter) return BigInt(data.length) === BigInt(filter.dataSize);
    const { offset, bytes, encoding } = filter.memcmp;
    const encoder = encoding === "base64" ? getBase64Encoder() : getBase58Encoder();
    const needle = new Uint8Array(encoder.encode(bytes));
    const at = Number(offset);
    return at + needle.length <= data.length && needle.every((byte, i) => data[at + i] === byte);
  });
}

/** `{ InstructionError: [index, { Custom: code }] }`, as a node reports a program's refusal, else the error's text. */
function nodeError(err: unknown): unknown {
  const inner = (err as { err?: () => { code?: number } })?.err?.();
  const index = (err as { index?: number })?.index;
  if (typeof index === "number" && inner && typeof inner.code === "number") {
    return { InstructionError: [index, { Custom: inner.code }] };
  }
  return String((err as { toString(): string })?.toString?.() ?? err);
}

export function chainRpc(w: World): ChainRpc {
  const calls: string[] = [];
  const statuses = new Map<string, { slot: bigint; err: unknown }>();
  const recorded: RpcTransaction[] = [];
  let fees: bigint[] = [];
  const extra = new Map<string, Handler>();
  const slot = () => w.client.svm.getClock().slot;
  const self: ChainRpc = {} as ChainRpc;
  // Sprint 50: every transaction the world lands is recorded as a node would answer it, the test's own as well as the
  // keeper's (a wallet's opening, a join), so the indexer can read the whole chain back through this RPC.
  const svm = w.client.svm as unknown as { sendTransaction(tx: never): unknown };
  const landOne = svm.sendTransaction.bind(svm);
  svm.sendTransaction = (tx: never) => {
    const result = landOne(tx);
    if (!isFailedTransaction(result as never)) {
      const signed = tx as unknown as { messageBytes: Uint8Array };
      const signature = getSignatureFromTransaction(tx);
      recorded.push(landedView(signature, signed.messageBytes, result, { slot: slot() }));
    }
    return result;
  };

  const handlers: Record<string, Handler> = {
    ...(simulationHandlers(w) as unknown as Record<string, Handler>),
    getAccountInfo: ([at, config]) => ({ context: { slot: slot() }, value: accountOf(w, at, config?.dataSlice) }),
    getMultipleAccounts: ([list, config]) => ({
      context: { slot: slot() },
      value: (list as Address[]).map((at) => accountOf(w, at, config?.dataSlice)),
    }),
    getProgramAccounts: ([program, config]) =>
      w.client.svm
        .getProgramAccounts(program)
        .filter((account) => matches(account.data, config?.filters ?? []))
        .map((account) => ({ pubkey: account.address, account: accountOf(w, account.address) })),
    getBalance: ([at]) => ({ context: { slot: slot() }, value: w.client.svm.getBalance(at) ?? 0n }),
    getBlockHeight: () => 999_000n,
    getMinimumBalanceForRentExemption: ([size]) => w.client.svm.minimumBalanceForRentExemption(BigInt(size)),
    getRecentPrioritizationFees: () => fees.map((fee, i) => ({ slot: BigInt(i + 1), prioritizationFee: fee })),
    getSignatureStatuses: ([signatures]) => ({
      context: { slot: slot() },
      value: (signatures as string[]).map((s) => {
        const found = statuses.get(s);
        return found
          ? { slot: found.slot, confirmations: null, err: found.err, confirmationStatus: "finalized" }
          : null;
      }),
    }),
    // Newest first, paged as a node pages: after `before`, down to (not including) `until`, at most `limit`.
    getSignaturesForAddress: ([at, config]) => {
      const sign = (tx: RpcTransaction) => tx.transaction.signatures[0];
      let list = recorded.filter((tx) => accountKeysOf(tx).includes(at)).reverse();
      const after = config?.before ? list.findIndex((tx) => sign(tx) === config.before) : -1;
      if (after >= 0) list = list.slice(after + 1);
      const stop = config?.until ? list.findIndex((tx) => sign(tx) === config.until) : -1;
      if (stop >= 0) list = list.slice(0, stop);
      return list.slice(0, Number(config?.limit ?? 1_000)).map((tx) => ({
        signature: sign(tx),
        slot: BigInt(tx.slot),
        err: tx.meta?.err ?? null,
        memo: null,
        blockTime: null,
        confirmationStatus: "finalized",
      }));
    },
    getTransaction: ([signature]) => {
      const tx = recorded.find((t) => t.transaction.signatures[0] === signature);
      return tx
        ? { ...tx, version: 0, meta: { ...tx.meta, fee: 5_000n, logMessages: [], status: { Ok: null } } }
        : null;
    },
  };

  async function sendTransaction([wire64]: any[]): Promise<string> {
    const tx = getTransactionDecoder().decode(getBase64Encoder().encode(wire64));
    const signature = getSignatureFromTransaction(tx as never);
    await self.beforeSend?.(signature);
    if (statuses.has(signature)) return signature; // a rebroadcast: the node drops the duplicate
    const result = w.client.svm.sendTransaction(tx as never);
    const failed = isFailedTransaction(result as never);
    const err = failed ? nodeError((result as unknown as { err(): unknown }).err()) : null;
    statuses.set(signature, { slot: slot(), err });
    // The blockhash is kept, as a cluster keeps one valid for ~150 blocks: a transaction another keeper prepared
    // before this one landed still lands, or fails on the program's own checks (tests/site/fake-chain.ts does the same).
    return signature;
  }

  const transport = async ({ payload }: { payload: unknown }) => {
    const { id, method, params } = payload as { id: number; method: string; params: any[] };
    calls.push(method);
    self.onCall?.(method);
    const own = extra.get(method);
    const answered = own ? await own(params ?? []) : undefined;
    if (answered !== undefined) return { jsonrpc: "2.0", id, result: wire(answered) };
    const handler = method === "sendTransaction" ? sendTransaction : handlers[method];
    if (!handler) return { jsonrpc: "2.0", id, error: { code: -32601, message: `fake RPC: no ${method}` } };
    return { jsonrpc: "2.0", id, result: wire(await handler(params ?? [])) };
  };

  Object.assign(self, {
    rpc: createSolanaRpcFromTransport(transport as never) as unknown as SolanaRpc,
    ...{ calls, transport },
    setFees: (next: bigint[]) => void (fees = next),
    answer: (method: string, handler: Handler) => void extra.set(method, handler),
  });
  return self;
}
