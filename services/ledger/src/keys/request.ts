/**
 * Purpose: the team's signed requests that issue, rotate and revoke an API key (Sprint 38): the text a record signer's
 *          wallet signs, in the panel's Sign-In With Solana layout (panel/request.ts: the domain first, the payload as
 *          canonical JSON on one line), twelve lines with a `Cluster:` line the panel writes from its own settings and
 *          the ledger checks against LEDGER_CLUSTER (the fix round: a devnet signature never applies on mainnet), and
 *          its own three purposes, which the panel's parser refuses as the panel's are refused here, so no signature
 *          made for one is accepted by the other. The panel's browser writes the text (the key's id and hash, never the
 *          key), so it carries the browser's time and nonce; `verifyKeyRequest` takes it back only as that canonical
 *          text, for the purpose the route expects, issued at most 5 minutes before and 1 minute ahead of the ledger's
 *          clock, its payload as its purpose's schema says (a field too many refused; a label or contact shaped like an
 *          email refused, a policy aid for "no email field until the founders decide" [PROP], not a guarantee), its
 *          nonce unused in memory, and signed by the wallet it names (Ed25519 over its UTF-8 bytes); the store keeps
 *          the nonce in its file with the change. The text is never kept: the label and contact go beside the keys.
 * Version: 0.2.0 (the fix round: the cluster line, the email check on the label too and tightened)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { REQUEST_AHEAD, REQUEST_SECONDS } from "../panel/request";
import { canonical, signedBy } from "../records";
import { isoOf, timeOfIso } from "../statements/time";
import { KEY_HASH, KEY_ID, QUOTA_MAX, QUOTA_MIN } from "./schema";

export type KeyPurpose = "keys.issue" | "keys.rotate" | "keys.revoke";
export type KeyRequest = {
  purpose: KeyPurpose;
  wallet: string;
  /** The cluster the panel that wrote the text serves: the ledger refuses any other than its own. */
  cluster: string;
  /** The key's id: the new key's on an issue, the old key's on a rotation and a revocation. */
  subject: string;
  payload: unknown;
  issuedAt: number;
  nonce: string;
};

export const KEYS_DOMAIN = "keys";
/** The verified nonces kept in memory at most [PROP], as the panel's; each is also kept in the file (keys/book.ts). */
export const MAX_KEY_NONCES = 10_000;

export const KEY_STATEMENTS: Record<KeyPurpose, string> = {
  "keys.issue": "Issue an API key in the Brot ledger. This moves no SOL.",
  "keys.rotate": "Rotate an API key in the Brot ledger: the old key stops working. This moves no SOL.",
  "keys.revoke": "Revoke an API key in the Brot ledger. This moves no SOL.",
};

/**
 * Whether a text looks like an email: an `@` followed by a domain-like word (`a@b.c`, `@ b.c`), or the "at ... dot"
 * spellings (`x at y dot com`, `x [at] y [dot] com`). A policy aid, not a guarantee [PROP].
 */
export function looksLikeEmail(text: string): boolean {
  const at = /@\s*[a-z0-9-]+(\s*\.\s*[a-z0-9-]+)+/i;
  const spelled =
    /(\bat\b|\[\s*at\s*\]|\(\s*at\s*\))\s*[a-z0-9-]+\s*((\.|\bdot\b|\[\s*dot\s*\]|\(\s*dot\s*\))\s*[a-z0-9-]+)+/i;
  return at.test(text) || spelled.test(text);
}

/** One line of printable text, trimmed, never shaped like an email. */
const line = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\u0000-\u001f\u007f]+$/, "one line of text")
    .refine((s) => s === s.trim(), "no space at either end")
    .refine((s) => !looksLikeEmail(s), "an email is not kept: name another channel");

export const IssuePayload = z
  .object({
    hash: z.string().regex(KEY_HASH),
    label: line(64),
    contact: line(120).nullable(),
    quota_daily: z.number().int().min(QUOTA_MIN).max(QUOTA_MAX),
  })
  .strict();
export const RotatePayload = z
  .object({ new_key_id: z.string().regex(KEY_ID), new_hash: z.string().regex(KEY_HASH) })
  .strict();
export const RevokePayload = z.object({ erase: z.boolean() }).strict();
const PAYLOADS: Record<KeyPurpose, z.ZodType> = {
  "keys.issue": IssuePayload,
  "keys.rotate": RotatePayload,
  "keys.revoke": RevokePayload,
};

/** A request that does not verify: the reason stays on the server; the caller is told only that it does not. */
export class KeyRequestRefused extends Error {
  override name = "KeyRequestRefused";
}

/** The exact text a wallet signs for `r`. */
export const keyRequestText = (r: KeyRequest): string =>
  [
    ...["brot.markets wants you to sign a request with your Solana account:", r.wallet, "", KEY_STATEMENTS[r.purpose]],
    ...["", `Purpose: ${r.purpose}`, `Domain: ${KEYS_DOMAIN}`, `Cluster: ${r.cluster}`, `Subject: ${r.subject}`],
    ...[`Payload: ${canonical(r.payload)}`, `Issued At: ${isoOf(r.issuedAt)}`, `Nonce: ${r.nonce}`],
  ].join("\n");

/** The request a signed text carries, when it is that request's canonical text with a valid payload; null otherwise. */
export function parseKeyRequest(message: string): KeyRequest | null {
  const lines = message.split("\n");
  if (lines.length !== 12 || lines[2] !== "" || lines[4] !== "") return null;
  const field = (i: number, name: string) =>
    lines[i]!.startsWith(`${name}: `) ? lines[i]!.slice(name.length + 2) : null;
  const purpose = field(5, "Purpose") as KeyPurpose | null;
  const [domain, cluster, subject] = [field(6, "Domain"), field(7, "Cluster"), field(8, "Subject")];
  const [payloadText, issuedText, nonce] = [field(9, "Payload"), field(10, "Issued At"), field(11, "Nonce")];
  if (purpose === null || !Object.hasOwn(KEY_STATEMENTS, purpose) || domain !== KEYS_DOMAIN) return null;
  if (cluster === null || !/^[a-z-]{1,16}$/.test(cluster)) return null;
  if (subject === null || !KEY_ID.test(subject) || payloadText === null || issuedText === null) return null;
  if (nonce === null || !/^[0-9a-f]{32}$/.test(nonce) || !isAddress(lines[1]!)) return null;
  try {
    const payload = PAYLOADS[purpose].safeParse(JSON.parse(payloadText));
    if (!payload.success) return null;
    const r: KeyRequest = {
      ...{ purpose, wallet: lines[1]!, cluster, subject, payload: payload.data },
      ...{ issuedAt: timeOfIso(issuedText), nonce },
    };
    return keyRequestText(r) === message ? r : null;
  } catch {
    return null;
  }
}

/** The nonces seen, each kept until its request could no longer verify; `cluster` is LEDGER_CLUSTER. */
export function createKeyRequestVerifier(now: () => number, cluster: string, maxNonces = MAX_KEY_NONCES) {
  const used = new Map<string, number>();
  return async function verifyKeyRequest(
    signed: { message: string; signature: string },
    purpose: KeyPurpose,
  ): Promise<KeyRequest> {
    const r = parseKeyRequest(signed.message);
    if (r === null) throw new KeyRequestRefused("not the canonical text of a key request");
    if (r.purpose !== purpose) throw new KeyRequestRefused("another purpose");
    if (r.cluster !== cluster) throw new KeyRequestRefused("another cluster");
    const t = now();
    if (r.issuedAt < t - REQUEST_SECONDS || r.issuedAt > t + REQUEST_AHEAD) throw new KeyRequestRefused("expired");
    if (used.has(r.nonce)) throw new KeyRequestRefused("the nonce was used");
    // The signature first: a forged request never takes a nonce's place in the map.
    if (!(await signedBy({ message: signed.message, signer: r.wallet, signature: signed.signature })))
      throw new KeyRequestRefused("the signature");
    for (const [n, until] of used) if (until <= t) used.delete(n);
    if (used.has(r.nonce)) throw new KeyRequestRefused("the nonce was used");
    if (used.size >= maxNonces) throw new KeyRequestRefused("too many requests in the window");
    used.set(r.nonce, r.issuedAt + REQUEST_SECONDS + REQUEST_AHEAD);
    return r;
  };
}
