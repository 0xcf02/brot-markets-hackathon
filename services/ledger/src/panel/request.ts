/**
 * Purpose: a signed request to the ledger that is not a record (Sprint 33): setting a registry subject's private fields
 *          (`private.set`), reading the open voucher batch's lines to load them (`vouchers.read`), and a BD reading its
 *          own statement (`bd.statement`). The ledger writes the exact text (`requestText`, in the Sign-In With Solana
 *          layout: the domain first, so a wallet can tell a page that is not brot.markets), the wallet signs it, and
 *          `verifyRequest` takes it back: that very canonical text, for the purpose, domain and subject the route
 *          expects, issued at most 5 minutes before and 1 minute ahead of the ledger's clock, its nonce never used
 *          before (kept until it expires; a restart forgets them and the window refuses old ones anyway), and signed by
 *          the wallet it names (Ed25519 over its UTF-8 bytes). Its payload is canonical JSON on one line. Unlike a
 *          record, the text is never kept: a private field it carries (a name) is written beside the log and the signer
 *          is kept as an operator id, so an erasure leaves nothing behind. Since the fix round the signature is
 *          checked before a nonce is kept, the map is pruned and capped, and a `private.set`'s nonce is also written in
 *          its registry's file with the change (writes.ts), so a restart cannot replay one. Holds no key.
 * Version: 0.2.0 (the fix round: verify first, the cap)
 * Sprint:  33 (the team panel for v5)
 */
import { randomBytes } from "node:crypto";
import { isAddress } from "@solana/kit";

import { canonical, signedBy } from "../records";
import { isoOf, timeOfIso } from "../statements/time";

export type Purpose = "private.set" | "vouchers.read" | "bd.statement";
export type PanelRequest = {
  purpose: Purpose;
  wallet: string;
  domain: string;
  subject: string;
  payload: unknown;
  issuedAt: number;
  nonce: string;
};

/** How long a request may be signed and sent back, and how far ahead a clock may be, in seconds [PROP]. */
export const REQUEST_SECONDS = 300;
export const REQUEST_AHEAD = 60;
/** The verified nonces kept in memory at most [PROP]; a `private.set`'s nonce is also kept in its file (writes.ts). */
export const MAX_NONCES = 10_000;

const STATEMENTS: Record<Purpose, string> = {
  "private.set": "Set a registry entry's private fields in the Brot ledger. This moves no SOL.",
  "vouchers.read": "Read the open voucher batch's lines to load them. This moves no SOL.",
  "bd.statement": "Show my BD statement. This moves no SOL.",
};
const LINE = /^[^\n\r]*$/;

/** A request that does not verify: the reason stays on the server; the caller is told only that it does not. */
export class RequestRefused extends Error {
  override name = "RequestRefused";
}

/** The exact text a wallet signs for `r`. */
export const requestText = (r: PanelRequest): string =>
  [
    ...["brot.markets wants you to sign a request with your Solana account:", r.wallet, "", STATEMENTS[r.purpose], ""],
    ...[`Purpose: ${r.purpose}`, `Domain: ${r.domain}`, `Subject: ${r.subject}`, `Payload: ${canonical(r.payload)}`],
    ...[`Issued At: ${isoOf(r.issuedAt)}`, `Nonce: ${r.nonce}`],
  ].join("\n");

/** A new request for `wallet`, issued now, with a random nonce. */
export function issueRequest(r: Omit<PanelRequest, "issuedAt" | "nonce">, now: number): string {
  if (!isAddress(r.wallet)) throw new RequestRefused("not a wallet address");
  if (![r.domain, r.subject].every((s) => LINE.test(s) && s.length <= 40)) throw new RequestRefused("a bad name");
  return requestText({ ...r, issuedAt: now, nonce: randomBytes(16).toString("hex") });
}

/** The request a signed text carries, when it is that request's canonical text; null otherwise. */
export function parseRequest(message: string): PanelRequest | null {
  const lines = message.split("\n");
  if (lines.length !== 11 || lines[2] !== "" || lines[4] !== "") return null;
  const field = (i: number, name: string) =>
    lines[i]!.startsWith(`${name}: `) ? lines[i]!.slice(name.length + 2) : null;
  const purpose = field(5, "Purpose") as Purpose | null;
  const [domain, subject, payloadText] = [field(6, "Domain"), field(7, "Subject"), field(8, "Payload")];
  const [issuedText, nonce] = [field(9, "Issued At"), field(10, "Nonce")];
  if (purpose === null || !(purpose in STATEMENTS) || domain === null || subject === null || payloadText === null)
    return null;
  if (issuedText === null || nonce === null || !/^[0-9a-f]{32}$/.test(nonce) || !isAddress(lines[1]!)) return null;
  try {
    const r: PanelRequest = {
      ...{ purpose, wallet: lines[1]!, domain, subject, payload: JSON.parse(payloadText) },
      ...{ issuedAt: timeOfIso(issuedText), nonce },
    };
    return requestText(r) === message ? r : null;
  } catch {
    return null;
  }
}

/** The nonces seen, each kept until its request could no longer verify; one set per route family. */
export function createRequestVerifier(now: () => number, maxNonces = MAX_NONCES) {
  const used = new Map<string, number>();
  return async function verifyRequest(
    signed: { message: string; signature: string },
    expect: { purpose: Purpose; domain: string; subject?: string },
  ): Promise<PanelRequest> {
    const r = parseRequest(signed.message);
    if (r === null) throw new RequestRefused("not the canonical text of a request");
    if (r.purpose !== expect.purpose || r.domain !== expect.domain)
      throw new RequestRefused("another purpose or domain");
    if (expect.subject !== undefined && r.subject !== expect.subject) throw new RequestRefused("another subject");
    const t = now();
    if (r.issuedAt < t - REQUEST_SECONDS || r.issuedAt > t + REQUEST_AHEAD) throw new RequestRefused("expired");
    if (used.has(r.nonce)) throw new RequestRefused("the nonce was used");
    // The signature first (the fix round): a forged request never takes a nonce's place in the map.
    if (!(await signedBy({ message: signed.message, signer: r.wallet, signature: signed.signature })))
      throw new RequestRefused("the signature");
    for (const [n, until] of used) if (until <= t) used.delete(n);
    // Checked again after the await, then taken: two copies of one request in flight pass once.
    if (used.has(r.nonce)) throw new RequestRefused("the nonce was used");
    if (used.size >= maxNonces) throw new RequestRefused("too many requests in the window");
    used.set(r.nonce, r.issuedAt + REQUEST_SECONDS + REQUEST_AHEAD);
    return r;
  };
}
