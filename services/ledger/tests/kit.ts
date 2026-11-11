/**
 * Purpose: the ledger service's no-cluster test kit (Sprint 31): addresses; a payer's chain, where a test sends the
 *          transactions a person would (a transfer under a memo, as `solana transfer --with-memo` builds it; a USDC
 *          `TransferChecked` under a memo, as `spl-token transfer --with-memo` builds it, with the node's token
 *          balances; a funding from the multisig in SOL or USDC, inside the multisig's own instruction, as a Squads
 *          vault transaction runs it; a `voucher_load` with its memo and the program's `VoucherLoaded` event), each
 *          landed as a node writes it in JSON; and the RPC the pipeline reads them through (the indexer kit's scripted
 *          listing and reads), with each account's lamports, owner and bytes (a wallet, a USDC mint, a token account),
 *          the rent-exempt minimum at `(128 + size) × 6,960`, the genesis hash and a node's version that is not a
 *          Surfpool fork (Sprint 32's cluster stamp), the finalized slot, the Clock, a balance, each landed signature's
 *          status at `confirmed`, a simulation that passes, and the sponsored SOL/USD account from a captured fixture.
 * Version: 0.1.1 (the second fix round: the signature statuses; 0.1.0: USDC, the slot, the Clock, the balance)
 * Sprint:  31 (the ledger service)
 */
import { address, getBase58Decoder, getBase64Decoder } from "@solana/kit";
import { EVENT_AUTHORITY, EVENT_IX_TAG, EVENTS, PROGRAM_ID, type RpcTransaction, type SolanaRpc } from "@brot/sdk/read";

import * as T from "../../../packages/sdk/src/idl/generated/types";
import { scripted } from "../../indexer/tests/fake-chain";
import { TOKEN_PROGRAM } from "../src/payouts/usdc";
import { checkedData, memoData, transferData } from "./kit-bytes";

export { fixture, mintBytes, tokenAccountBytes } from "./kit-bytes";

export const AT = (c: string) => `${"1".repeat(31)}${c}`;
export const SOL = 1_000_000_000n;
export const USDC = 1_000_000n;
export const [OPS, MULTISIG, SQUADS, AUTHORITY, MINT] = [AT("P"), AT("M"), AT("Q"), AT("V"), AT("U")];
export const GENESIS = "7kTaUuJSoBS8CSSiHDZ3ETFig7ZNxVGoBEHGasbA3tRr";
const [SYSTEM, MEMO] = ["11111111111111111111111111111111", "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"];
const CLOCK = "SysvarC1ock11111111111111111111111111111111";
const SIGNED_BY_FIRST = { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 };
const b58 = getBase58Decoder();

type Known = { lamports: bigint; size?: number; executable?: boolean; owner?: string; data?: Uint8Array };
type Balance = {
  accountIndex: number;
  mint: string;
  owner: string;
  uiTokenAmount: { amount: string; decimals: number };
};

let sent = 0;
export class PayerChain {
  readonly txs: RpcTransaction[] = [];
  slot = 7_000;
  unixTime = 1_800_000_000n;
  readonly balances = new Map<string, Known>();
  priceAccount: { owner: string; data: Uint8Array } | null = null;

  /** The first key signs, as the node's JSON header says (the fee payer: the payer, a multisig member, a stranger). */
  private land(keys: string[], instructions: unknown[], inner: unknown[] = [], tokens: Balance[] = []): string {
    this.slot += 1;
    sent += 1;
    const signature = b58.decode(
      new Uint8Array(64).map((_, i) => (i === 0 ? 0xdd : i < 5 ? sent >> (8 * (i - 1)) : 9)),
    );
    this.txs.push({
      ...{ slot: BigInt(this.slot), blockTime: BigInt(1_800_000_000 + this.slot) },
      transaction: { signatures: [signature], message: { accountKeys: keys, instructions, header: SIGNED_BY_FIRST } },
      meta: {
        ...{ err: null, preTokenBalances: tokens, postTokenBalances: tokens },
        innerInstructions: inner.length === 0 ? [] : [{ index: 0, instructions: inner }],
      },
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

  /** `owner` moves `units` of `mint` from its account `source` to `dest` (owned by `to`), then the memo (spl-token's shape). */
  tokenTransfer(owner: string, source: string, dest: string, to: string, units: bigint, memo: string, mint = MINT) {
    const keys = [owner, source, mint, dest, TOKEN_PROGRAM, MEMO];
    const ixs = [
      { programIdIndex: 4, accounts: [1, 2, 3, 0], data: checkedData(units) },
      { programIdIndex: 5, accounts: [], data: memoData(memo) },
    ];
    const amount = { amount: "0", decimals: 6 };
    const tokens = [
      { accountIndex: 1, mint, owner, uiTokenAmount: amount },
      { accountIndex: 3, mint, owner: to, uiTokenAmount: amount },
    ];
    return this.land(keys, ixs, [], tokens);
  }

  /** The multisig's vault pays `to` inside the multisig program's instruction, with the memo inner too (Squads). */
  multisigTransfer(to: string, lamports: bigint, memo: string, from = MULTISIG): string {
    const keys = [AT("X"), from, to, SQUADS, SYSTEM, MEMO];
    const top = [{ programIdIndex: 3, accounts: [0, 1, 2], data: b58.decode(new Uint8Array([1])) }];
    const inner = [
      { programIdIndex: 4, accounts: [1, 2], data: transferData(lamports) },
      { programIdIndex: 5, accounts: [], data: memoData(memo) },
    ];
    return this.land(keys, top, inner);
  }

  /** The multisig's vault sends USDC from its account `source` to the payer's account `dest` (Squads, inner). */
  multisigTokenTransfer(source: string, dest: string, units: bigint, memo: string, from = MULTISIG, mint = MINT) {
    const keys = [AT("X"), from, source, mint, dest, SQUADS, TOKEN_PROGRAM, MEMO];
    const top = [{ programIdIndex: 5, accounts: [0, 1, 2, 4], data: b58.decode(new Uint8Array([1])) }];
    const inner = [
      { programIdIndex: 6, accounts: [2, 3, 4, 1], data: checkedData(units) },
      { programIdIndex: 7, accounts: [], data: memoData(memo) },
    ];
    const amount = { amount: "0", decimals: 6 };
    const tokens = [
      { accountIndex: 2, mint, owner: from, uiTokenAmount: amount },
      { accountIndex: 4, mint, owner: OPS, uiTokenAmount: amount },
    ];
    return this.land(keys, top, inner, tokens);
  }

  /** The voucher authority loads a voucher: the program's instruction and its `VoucherLoaded` event, then the memo. */
  voucherLoad(authority: string, baker: string, voucher: string, lamports: bigint, nonce: bigint, memo: string) {
    const keys = [authority, PROGRAM_ID, EVENT_AUTHORITY, MEMO, baker, voucher];
    const { discriminator } = EVENTS.find((e) => e.name === "VoucherLoaded")!;
    const [loadedBy, who, at] = [address(authority), address(baker), address(voucher)];
    const payload = T.getVoucherLoadedEncoder().encode({
      ...{ loadedBy, baker: who, voucher: at, lamports, nonce },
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
      const data = known.data ?? new Uint8Array(known.size ?? 0);
      return {
        ...{ lamports: known.lamports, owner: known.owner ?? SYSTEM, executable: known.executable ?? false },
        ...{ rentEpoch: 0n, space: BigInt(data.length), data: [getBase64Decoder().decode(data), "base64"] },
      };
    };
    const clock = () => {
      const data = new Uint8Array(40);
      new DataView(data.buffer).setBigUint64(0, BigInt(this.slot), true);
      new DataView(data.buffer).setBigInt64(32, this.unixTime, true);
      return { lamports: 1n, owner: AT("S"), executable: false, data: [getBase64Decoder().decode(data), "base64"] };
    };
    const price = this.priceAccount;
    const priced = price && {
      ...{ lamports: 1n, owner: price.owner, executable: false },
      data: [getBase64Decoder().decode(price.data), "base64"],
    };
    const ok = <T>(value: T) => ({ send: async () => value });
    const landed = { err: null, confirmationStatus: "confirmed", slot: 1n, confirmations: 1n };
    return Object.assign(rpc, {
      getMultipleAccounts: (addresses: string[]) => ok({ value: addresses.map(account) }),
      getGenesisHash: () => ok(GENESIS),
      getVersion: () => ok({ "solana-core": "3.1.10", "feature-set": 1 }), // not a fork (Sprint 32's cluster stamp)
      getSignatureStatuses: (sigs: string[]) =>
        ok({ value: sigs.map((s) => (this.txs.some((t) => t.transaction.signatures[0] === s) ? landed : null)) }),
      getSlot: () => ok(BigInt(this.slot)),
      getBalance: (at: string) => ok({ context: { slot: 1n }, value: this.balances.get(at)?.lamports ?? 0n }),
      getLatestBlockhash: () => ok({ context: { slot: 0n }, value: { blockhash: SYSTEM, lastValidBlockHeight: 0n } }),
      simulateTransaction: () =>
        ok({
          context: { slot: 0n },
          value: { err: null, logs: [], accounts: null, unitsConsumed: 0n, returnData: null },
        }),
      getMinimumBalanceForRentExemption: (size: bigint) => ok((128n + BigInt(size)) * 6_960n),
      getAccountInfo: (at: string) =>
        ok({ context: { slot: 1n }, value: at === CLOCK ? clock() : (account(at) ?? priced) }),
    }) as unknown as SolanaRpc;
  }
}
