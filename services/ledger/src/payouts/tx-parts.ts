/**
 * Purpose: the parts of a landed transaction the payout scans read (Sprint 31; moved from landed.ts in the fix round):
 *          every instruction, top-level then inner, each with a place unique in its transaction; the System Program
 *          transfers (from, to, lamports); the memos as text (both memo programs); and, for the BD's fixed pay in USDC
 *          (decision D), the classic Token program's `Transfer` and `TransferChecked` moves, with the owners of their
 *          source and destination and the mint as the node's token balances name them (`preTokenBalances`,
 *          `postTokenBalances`), and `TransferChecked`'s own mint account. Pure over the node's JSON.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { getBase58Encoder } from "@solana/kit";
import { accountKeysOf, type RpcTransaction } from "@brot/sdk/read";

import { TOKEN_PROGRAM } from "./usdc";

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const MEMO_PROGRAMS = new Set([
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
]);

export type Ix = { programIdIndex: number; accounts: readonly number[]; data: string; at: number };
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const bytesOf = (ix: Ix) => new Uint8Array(getBase58Encoder().encode(ix.data));

/** Every instruction, top-level then inner, each with a place unique in its transaction. */
export function instructionsOf(tx: RpcTransaction): Ix[] {
  const top = (tx.transaction.message as unknown as { instructions?: readonly Omit<Ix, "at">[] }).instructions ?? [];
  const inner = (tx.meta?.innerInstructions ?? []).flatMap((g) =>
    (g.instructions as unknown as Omit<Ix, "at">[]).map((ix, j) => ({ ...ix, at: (Number(g.index) + 1) * 1_000 + j })),
  );
  return [...top.map((ix, i) => ({ ...ix, at: i })), ...inner];
}

/** The System Program transfers among `ixs`, as (from, to, lamports). */
export function transfersOf(ixs: readonly Ix[], keys: readonly string[]) {
  return ixs
    .filter((ix) => keys[ix.programIdIndex] === SYSTEM_PROGRAM)
    .map((ix) => ({ ix, data: bytesOf(ix) }))
    .filter((t) => t.data.length === 12 && view(t.data).getUint32(0, true) === 2)
    .map((t) => ({
      at: t.ix.at,
      from: keys[t.ix.accounts[0]!]!,
      to: keys[t.ix.accounts[1]!]!,
      lamports: view(t.data).getBigUint64(4, true),
    }));
}

/** The memos of a transaction, top-level and inner, as text. */
export function memosOf(tx: RpcTransaction): string[] {
  const keys = accountKeysOf(tx);
  return instructionsOf(tx)
    .filter((ix) => MEMO_PROGRAMS.has(keys[ix.programIdIndex]!))
    .map((ix) => new TextDecoder().decode(bytesOf(ix)));
}

type TokenBalance = { accountIndex: number | bigint; mint: string; owner?: string };
export type TokenMove = {
  at: number;
  source: string;
  destination: string;
  /** The owners of the source and the destination, as the node's token balances say; null when they do not. */
  from: string | null;
  to: string | null;
  mint: string | null;
  authority: string;
  units: bigint;
};

/** The classic Token program's `Transfer` (3) and `TransferChecked` (12) moves of a transaction. */
export function tokenMovesOf(tx: RpcTransaction, ixs: readonly Ix[], keys: readonly string[]): TokenMove[] {
  const meta = tx.meta as unknown as { preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[] } | null;
  const balances = new Map<string, TokenBalance>();
  for (const b of [...(meta?.preTokenBalances ?? []), ...(meta?.postTokenBalances ?? [])])
    balances.set(keys[Number(b.accountIndex)]!, b);
  return ixs
    .filter((ix) => keys[ix.programIdIndex] === TOKEN_PROGRAM)
    .map((ix) => ({ ix, data: bytesOf(ix) }))
    .filter((t) => (t.data[0] === 3 && t.data.length === 9) || (t.data[0] === 12 && t.data.length === 10))
    .map(({ ix, data }) => {
      const checked = data[0] === 12;
      const [source, destination] = [keys[ix.accounts[0]!]!, keys[ix.accounts[checked ? 2 : 1]!]!];
      const mint = checked ? keys[ix.accounts[1]!]! : (balances.get(source)?.mint ?? null);
      return {
        ...{ at: ix.at, source, destination, mint, authority: keys[ix.accounts[checked ? 3 : 2]!]! },
        ...{ from: balances.get(source)?.owner ?? null, to: balances.get(destination)?.owner ?? null },
        units: view(data).getBigUint64(1, true),
      };
    });
}
