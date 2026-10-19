/**
 * Purpose: whether `signature` is `wallet`'s Ed25519 signature of `message`, on the server only, with Node's own
 *          crypto (no library): the wallet's 32 bytes wrapped as a SubjectPublicKeyInfo, then `crypto.verify`. Anything
 *          malformed (not an address, not 64 bytes) is false, never a throw.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { createPublicKey, verify } from "node:crypto";
import { getBase58Encoder, isAddress } from "@solana/kit";

/** The DER prefix of an Ed25519 SubjectPublicKeyInfo (RFC 8410), before the key's 32 bytes. */
const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");

export function verifyWalletSignature(wallet: string, message: Uint8Array, signature: Uint8Array): boolean {
  if (!isAddress(wallet) || signature.length !== 64) return false;
  try {
    const raw = Buffer.from(getBase58Encoder().encode(wallet));
    const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519, raw]), format: "der", type: "spki" });
    return verify(null, message, key, signature);
  } catch {
    return false;
  }
}
