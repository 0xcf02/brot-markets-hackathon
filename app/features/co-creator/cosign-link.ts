/**
 * Purpose: the co-creator link (path B; Sprint 37b): the site's /open/cosign page with the half-signed opening as the
 *          URL's fragment, the part of a link a browser never sends to a server, so the opening travels from the
 *          project to the KOL without any server of ours seeing it (and the measurement leaves fragments out). Pure:
 *          the wallet's signed bytes become the SDK's payload, and a page's fragment becomes the transaction again.
 *          The fix round (privacy M1, red team 8): the page takes the fragment once and strips it from the address bar
 *          and the history, so no later navigation or script reads it; a malformed fragment is a bad link, never a
 *          crash; and the bytes a wallet hands back are compared with the bytes reviewed.
 * Version: 0.1.0 (the fix round)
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

/** The transaction a page's fragment carries (with or without its "#"), or `null` for none or a malformed one. */
export function fromFragment(hash: string): Transaction | null {
  const text = hash.startsWith("#") ? hash.slice(1) : hash;
  if (text === "") return null;
  try {
    return decodeCoSign(decodeURIComponent(text));
  } catch {
    return null; // a bad "%" sequence (URIError): a bad link
  }
}

/** What `takeFragment` needs of a window, so a test can hand it a fake one. */
export type FragmentWindow = {
  location: { hash: string; pathname: string; search: string };
  history: { state: unknown; replaceState(state: unknown, unused: string, url: string): void };
};

/** The page's fragment, taken out of the address bar and the history entry in the same step (privacy M1). */
export function takeFragment(win: FragmentWindow): string {
  const hash = win.location.hash;
  if (hash !== "") win.history.replaceState(win.history.state, "", win.location.pathname + win.location.search);
  return hash;
}

let taken: string | null = null;

/** The fragment this page load carried, taken once per load (a second render reads the memory, not the URL). */
export function fragmentOnce(win: FragmentWindow): string {
  if (taken === null) taken = takeFragment(win);
  return taken;
}

/** The wallet signed the very bytes that were reviewed (red team 6, DA-03): a wallet that changed them is refused. */
export const sameBytes = (signed: Uint8Array, reviewed: Uint8Array): boolean =>
  signed.length === reviewed.length && signed.every((b, i) => b === reviewed[i]);
