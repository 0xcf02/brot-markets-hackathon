/**
 * Purpose: the co-creator link (path B; Sprint 37b): the site's /open/cosign page with the half-signed opening as the
 *          URL's fragment, the part of a link a browser never sends to a server, so the opening travels from the
 *          project to the KOL without any server of ours seeing it (and the measurement leaves fragments out). Pure:
 *          the wallet's signed bytes become the SDK's payload, and a page's fragment becomes the transaction again.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
import { getTransactionDecoder, type Transaction } from "@solana/kit";
import { decodeCoSign, encodeCoSign } from "@brot/sdk/tx";

/** The route the co-creator opens, under the site's base path. */
export const COSIGN_PATH = "/open/cosign";

/** The link for `signed` (a wallet's serialized, half-signed transaction) on `origin` under `basePath`. */
export function cosignLink(origin: string, basePath: string, signed: Uint8Array): string {
  const transaction = getTransactionDecoder().decode(signed) as Transaction;
  return `${origin}${basePath}${COSIGN_PATH}#${encodeCoSign(transaction)}`;
}

/** The transaction a page's fragment carries (with or without its "#"), or `null`. */
export function fromFragment(hash: string): Transaction | null {
  const text = hash.startsWith("#") ? hash.slice(1) : hash;
  return text === "" ? null : decodeCoSign(decodeURIComponent(text));
}
