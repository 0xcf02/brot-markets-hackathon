/**
 * Purpose: the bytes the ledger's test kit builds (Sprint 31): a captured account of tests/fixtures; the instruction
 *          data of a System Program transfer, a Token program `TransferChecked` (6 decimals) and a memo, in base58 as a
 *          node writes them in JSON; and a classic token account's and a mint's account bytes, at their fixed offsets.
 * Version: 0.1.0 (the fix round: moved from kit.ts, with the USDC accounts)
 * Sprint:  31 (the ledger service)
 */
import { readFileSync } from "node:fs";
import { address, getAddressEncoder, getBase58Decoder } from "@solana/kit";

const b58 = getBase58Decoder();
const enc = getAddressEncoder();

/** A captured account of tests/fixtures (its bytes and owner, as index.json records them). */
export function fixture(name: string): { owner: string; data: Uint8Array } {
  const root = new URL("../../../tests/fixtures/", import.meta.url);
  const index = JSON.parse(readFileSync(new URL("index.json", root), "utf8")) as Record<string, { owner: string }>;
  return { owner: index[name]!.owner, data: new Uint8Array(readFileSync(new URL(`${name}.bin`, root))) };
}

export const transferData = (lamports: bigint) => {
  const bytes = new Uint8Array(12);
  new DataView(bytes.buffer).setUint32(0, 2, true);
  new DataView(bytes.buffer).setBigUint64(4, lamports, true);
  return b58.decode(bytes);
};

export const checkedData = (units: bigint) => {
  const bytes = new Uint8Array(10);
  bytes[0] = 12;
  new DataView(bytes.buffer).setBigUint64(1, units, true);
  bytes[9] = 6;
  return b58.decode(bytes);
};

export const memoData = (memo: string) => b58.decode(new TextEncoder().encode(memo));

/** A token account's 165 bytes: mint, owner, amount, initialized. */
export function tokenAccountBytes(mint: string, owner: string, amount: bigint): Uint8Array {
  const data = new Uint8Array(165);
  data.set(enc.encode(address(mint)), 0);
  data.set(enc.encode(address(owner)), 32);
  new DataView(data.buffer).setBigUint64(64, amount, true);
  data[108] = 1;
  return data;
}

/** A mint's 82 bytes with `decimals`, initialized. */
export function mintBytes(decimals: number): Uint8Array {
  const data = new Uint8Array(82);
  data[44] = decimals;
  data[45] = 1;
  return data;
}
