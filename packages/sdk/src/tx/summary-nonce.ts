/**
 * Purpose: the signed-bytes summary of the four System Program instructions a co-created opening's durable nonce takes
 *          (./nonce.ts, Sprint 37b), each trusted only in the exact shape this SDK builds and only for the fee payer's
 *          own co-signing nonce: its creation with seed (at most `NONCE_RENT_CAP` lamports, back when withdrawn), its
 *          initialization with the fee payer as authority, its advance as a transaction's first instruction, and its
 *          withdrawal to the fee payer. Any other System Program instruction stays untrusted (./summary.ts).
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
import { AccountRole, getAddressDecoder, getAddressEncoder, type Address, type Instruction } from "@solana/kit";

import { SYSTEM_PROGRAM_ID } from "../read/constants";
import { formatSol } from "../read/format";
import { sha256 } from "../read/math/sha256";
import { COSIGN_NONCE_SEED, NONCE_ACCOUNT_LEN, RECENT_BLOCKHASHES_SYSVAR, RENT_SYSVAR, SYSTEM_IX } from "./nonce";

/** The most a nonce's creation may move: its rent is 1,447,680 lamports at today's rate; 0.01 SOL leaves room. */
export const NONCE_RENT_CAP = 10_000_000n;

export type NonceItem = { name: string; text: string; trusted: boolean; lamportsAtMost: bigint };

const key = (at: string) => getAddressEncoder().encode(at as Address) as Uint8Array;
const seed = Uint8Array.from(COSIGN_NONCE_SEED, (c) => c.charCodeAt(0));

/** The fee payer's co-signing nonce, `createWithSeed(payer, "brot-cosign", System)`, computed synchronously. */
export function cosignNonceOf(payer: Address): Address {
  const bytes = new Uint8Array(64 + seed.length);
  bytes.set(key(payer), 0);
  bytes.set(seed, 32);
  bytes.set(key(SYSTEM_PROGRAM_ID), 32 + seed.length);
  return getAddressDecoder().decode(sha256(bytes));
}

const u64At = (data: Uint8Array, at: number) =>
  new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(at, true);
const addressAt = (data: Uint8Array, at: number) => getAddressDecoder().decode(data.subarray(at, at + 32));

/**
 * A System Program instruction of the co-signing nonce, in words, trusted when shaped as ./nonce.ts builds it for
 * `payer`; `null` when it is none of the four (the caller flags it as an instruction this SDK did not build).
 */
export function describeNonce(ix: Instruction, index: number, payer?: Address): NonceItem | null {
  const data = (ix.data ?? new Uint8Array()) as Uint8Array;
  const acc = (ix.accounts ?? []).map((m) => ({ address: m.address as string, role: m.role }));
  if (ix.programAddress !== SYSTEM_PROGRAM_ID || data.length < 4) return null;
  const tag = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true);
  const nonce = payer === undefined ? undefined : cosignNonceOf(payer);
  const own = acc[0]?.address === nonce && acc[0]?.role === AccountRole.WRITABLE;
  const item = (name: string, ok: boolean, text: string, lamports = 0n): NonceItem => ({
    name,
    trusted: ok && payer !== undefined,
    text:
      ok && payer !== undefined
        ? text
        : `${text}: not the fee payer's co-signing nonce as this SDK builds it, do not sign`,
    lamportsAtMost: lamports,
  });
  switch (tag) {
    case SYSTEM_IX.advanceNonce: {
      const ok = index === 0 && data.length === 4 && acc.length === 3 && own;
      const shape = ok && acc[1].address === RECENT_BLOCKHASHES_SYSVAR && acc[2].address === payer;
      return item(
        "advanceNonce",
        shape,
        `Advance the co-signing nonce ${acc[0]?.address} of ${acc[2]?.address}: this transaction stays valid until it lands or the nonce advances again (no blockhash expiry), and nothing moves`,
      );
    }
    case SYSTEM_IX.createAccountWithSeed: {
      const length = data.length >= 44 ? Number(u64At(data, 36)) : -1;
      if (length !== seed.length || data.length !== 44 + length + 48)
        return item("createNonce", false, "Create an account");
      const text = ascii(data.subarray(44, 44 + length));
      const lamports = u64At(data, 44 + length);
      const space = u64At(data, 52 + length);
      const ok =
        acc.length === 2 &&
        acc[0].address === payer &&
        acc[1].address === nonce &&
        addressAt(data, 4) === payer &&
        text === COSIGN_NONCE_SEED &&
        space === BigInt(NONCE_ACCOUNT_LEN) &&
        addressAt(data, 60 + length) === SYSTEM_PROGRAM_ID &&
        lamports <= NONCE_RENT_CAP;
      return item(
        "createNonce",
        ok,
        `Create the co-signing nonce account ${acc[1]?.address} of ${acc[0]?.address}, paying its rent of ${formatSol(lamports)} SOL (back when it is withdrawn)`,
        lamports,
      );
    }
    case SYSTEM_IX.initializeNonce: {
      const ok = data.length === 36 && acc.length === 3 && own && addressAt(data, 4) === payer;
      const sysvars = ok && acc[1].address === RECENT_BLOCKHASHES_SYSVAR && acc[2].address === RENT_SYSVAR;
      return item(
        "initializeNonce",
        sysvars,
        `Make ${acc[0]?.address} a durable nonce whose authority is ${data.length === 36 ? addressAt(data, 4) : "unreadable"}`,
      );
    }
    case SYSTEM_IX.withdrawNonce: {
      const ok = data.length === 12 && acc.length === 5 && own && acc[1].address === payer && acc[4].address === payer;
      const sysvars = ok && acc[2].address === RECENT_BLOCKHASHES_SYSVAR && acc[3].address === RENT_SYSVAR;
      const amount = data.length === 12 ? formatSol(u64At(data, 4)) : "?";
      return item(
        "withdrawNonce",
        sysvars,
        `Withdraw ${amount} SOL from the co-signing nonce ${acc[0]?.address} back to ${acc[1]?.address}; its whole balance closes it, and no proposal signed on it can land after that`,
      );
    }
    default:
      return null;
  }
}

/** ASCII only (this SDK's seed is ASCII): no `TextDecoder`, which the SDK's portability rule keeps out. */
function ascii(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => (b < 0x80 ? String.fromCharCode(b) : "�")).join("");
}
