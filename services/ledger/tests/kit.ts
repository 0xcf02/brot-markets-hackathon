/**
 * Purpose: the ledger service's no-cluster test kit (Sprint 31): addresses; a payer's chain, where a test sends the
 *          transactions a person would (a transfer under a memo, as `solana transfer --with-memo` builds it; a funding
 *          from the multisig, top-level or inside the multisig's own instruction, as a Squads vault transaction runs
 *          it; a `voucher_load` with its memo and the program's `VoucherLoaded` event), each landed as a node writes it in
 *          JSON; and the RPC the pipeline reads them through (the indexer kit's scripted listing and reads), with each
 *          wallet's balance and size, the rent-exempt minimum at `(128 + size) × 6,960`, the genesis hash, a simulation
 *          that passes, and the sponsored SOL/USD account from a captured fixture.
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
 */
import { readFileSync } from "node:fs";
import { address, getBase58Decoder, getBase64Decoder } from "@solana/kit";
import { EVENT_AUTHORITY, EVENT_IX_TAG, EVENTS, PROGRAM_ID, type RpcTransaction, type SolanaRpc } from "@brot/sdk/read";

import * as T from "../../../packages/sdk/src/idl/generated/types";
import { scripted } from "../../indexer/tests/fake-chain";

export const AT = (c: string) => `${"1".repeat(31)}${c}`;
export const SOL = 1_000_000_000n;
export const [OPS, MULTISIG, SQUADS, AUTHORITY] = [AT("P"), AT("M"), AT("Q"), AT("V")];
export const GENESIS = "7kTaUuJSoBS8CSSiHDZ3ETFig7ZNxVGoBEHGasbA3tRr";
const [SYSTEM, MEMO] = ["11111111111111111111111111111111", "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"];
const b58 = getBase58Decoder();

/** A captured account of tests/fixtures (its bytes and owner, as index.json records them). */
export function fixture(name: string): { owner: string; data: Uint8Array } {
  const root = new URL("../../../tests/fixtures/", import.meta.url);
  const index = JSON.parse(readFileSync(new URL("index.json", root), "utf8")) as Record<string, { owner: string }>;
  return { owner: index[name]!.owner, data: new Uint8Array(readFileSync(new URL(`${name}.bin`, root))) };
}

const transferData = (lamports: bigint) => {
  const bytes = new Uint8Array(12);
  new DataView(bytes.buffer).setUint32(0, 2, true);
  new DataView(bytes.buffer).setBigUint64(4, lamports, true);
  return b58.decode(bytes);
};
const memoData = (memo: string) => b58.decode(new TextEncoder().encode(memo));

let sent = 0;
export class PayerChain {
  readonly txs: RpcTransaction[] = [];
  slot = 7_000;
  readonly balances = new Map<string, { lamports: bigint; size?: number; executable?: boolean }>();
  priceAccount: { owner: string; data: Uint8Array } | null = null;

  private land(keys: string[], instructions: unknown[], inner: unknown[] = []): string {
    this.slot += 1;
    sent += 1;
    const signature = b58.decode(
      new Uint8Array(64).map((_, i) => (i === 0 ? 0xdd : i < 5 ? sent >> (8 * (i - 1)) : 9)),
    );
    this.txs.push({
      ...{ slot: BigInt(this.slot), blockTime: BigInt(1_800_000_000 + this.slot) },
      transaction: { signatures: [signature], message: { accountKeys: keys, instructions } },
      meta: { err: null, innerInstructions: inner.length === 0 ? [] : [{ index: 0, instructions: inner }] },
    } as unknown as RpcTransaction);
    return signature;
  }

  /** `from` sends `lamports` to `to`, then the memo, top-level (the CLI's shape). */
  transfer(from: string, to: string, lamports: bigint, memo: string | null): string {
    const keys = [...new Set([from, to, SYSTEM, MEMO])];
    const ixs = [
      { programIdIndex: keys.indexOf(SYSTEM), accounts: [0, keys.indexOf(to)], data: transferData(lamports) },
    ];
    if (memo !== null) ixs.push({ programIdIndex: keys.indexOf(MEMO), accounts: [], data: memoData(memo) });
    return this.land(keys, ixs);
  }

  /** The multisig's vault pays `to` inside the multisig program's instruction, with the memo inner too (Squads). */
  multisigTransfer(to: string, lamports: bigint, memo: string): string {
    const keys = [AT("X"), MULTISIG, to, SQUADS, SYSTEM, MEMO];
    const top = [{ programIdIndex: 3, accounts: [0, 1, 2], data: b58.decode(new Uint8Array([1])) }];
    const inner = [
      { programIdIndex: 4, accounts: [1, 2], data: transferData(lamports) },
      { programIdIndex: 5, accounts: [], data: memoData(memo) },
    ];
    return this.land(keys, top, inner);
  }

  /** The voucher authority loads a voucher: the program's instruction and its `VoucherLoaded` event, then the memo. */
  voucherLoad(
    authority: string,
    baker: string,
    voucher: string,
    lamports: bigint,
    nonce: bigint,
    memo: string,
  ): string {
    const keys = [authority, PROGRAM_ID, EVENT_AUTHORITY, MEMO, baker, voucher];
    const { discriminator } = EVENTS.find((e) => e.name === "VoucherLoaded")!;
    const [loadedBy, who, at] = [address(authority), address(baker), address(voucher)];
    const payload = T.getVoucherLoadedEncoder().encode({
      loadedBy,
      baker: who,
      voucher: at,
      lamports,
      nonce,
      expiresAt: 1_805_000_000n,
    });
    const event = b58.decode(new Uint8Array([EVENT_IX_TAG, discriminator, ...payload]));
    const top = [
      { programIdIndex: 1, accounts: [0, 5, 4, 2, 1], data: b58.decode(new Uint8Array([41])) },
      { programIdIndex: 3, accounts: [], data: memoData(memo) },
    ];
    return this.land(keys, top, [{ programIdIndex: 1, accounts: [2], data: event }]);
  }

  rpc(): SolanaRpc {
    const { rpc } = scripted({ txs: this.txs });
    const account = (at: string) => {
      const known = this.balances.get(at);
      if (!known) return null;
      const size = known.size ?? 0;
      const data = [getBase64Decoder().decode(new Uint8Array(size)), "base64"];
      return {
        lamports: known.lamports,
        owner: SYSTEM,
        executable: known.executable ?? false,
        rentEpoch: 0n,
        space: BigInt(size),
        data,
      };
    };
    const price = this.priceAccount;
    return Object.assign(rpc, {
      getMultipleAccounts: (addresses: string[]) => ({ send: async () => ({ value: addresses.map(account) }) }),
      getGenesisHash: () => ({ send: async () => GENESIS }),
      getLatestBlockhash: () => ({
        send: async () => ({ context: { slot: 0n }, value: { blockhash: SYSTEM, lastValidBlockHeight: 0n } }),
      }),
      simulateTransaction: () => ({
        send: async () => ({
          context: { slot: 0n },
          value: { err: null, logs: [], accounts: null, unitsConsumed: 0n, returnData: null },
        }),
      }),
      getMinimumBalanceForRentExemption: (size: bigint) => ({ send: async () => (128n + BigInt(size)) * 6_960n }),
      getAccountInfo: () => ({
        send: async () => ({
          context: { slot: 1n },
          value: price && {
            lamports: 1n,
            owner: price.owner,
            executable: false,
            data: [getBase64Decoder().decode(price.data), "base64"],
          },
        }),
      }),
    }) as unknown as SolanaRpc;
  }
}
