/**
 * Purpose: the text a record signer's wallet signs to issue, rotate or revoke an API key (Sprint 38), written in the
 *          panel's browser exactly as the ledger's keys/request.ts writes it: the Sign-In With Solana layout of the
 *          panel's requests (the domain first, the wallet on the second line, which the site's ledger route checks
 *          against the session), the purpose's statement, the cluster the panel serves (its settings' chain; the
 *          ledger refuses any other than its own: the fix round), the payload as canonical JSON (keys sorted) on one
 *          line, the browser's time (the ledger accepts 5 minutes back and 1 ahead) and a random 16-byte nonce. The
 *          ledger takes back only this canonical text; tests/site/admin-keys.test.ts checks the two writers agree. And
 *          the ledger's email check (`looksLikeEmail`, the same rule, a policy aid), so the form refuses before signing.
 *          Pure.
 * Version: 0.2.0 (the fix round: the cluster line, the email check)
 * Sprint:  38 (the open API with keys, built switched off)
 */

export type KeyAct = "issue" | "rotate" | "revoke";
export type IssuePayload = { hash: string; label: string; contact: string | null; quota_daily: number };
export type RotatePayload = { new_key_id: string; new_hash: string };
export type RevokePayload = { erase: boolean };

const STATEMENTS: Record<KeyAct, string> = {
  issue: "Issue an API key in the Brot ledger. This moves no SOL.",
  rotate: "Rotate an API key in the Brot ledger: the old key stops working. This moves no SOL.",
  revoke: "Revoke an API key in the Brot ledger. This moves no SOL.",
};

/** JSON with every object's keys sorted, as the ledger's `canonical`. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

/** Whether a text looks like an email, as the ledger judges it (keys/request.ts `looksLikeEmail`). */
export function looksLikeEmail(text: string): boolean {
  const at = /@\s*[a-z0-9-]+(\s*\.\s*[a-z0-9-]+)+/i;
  const spelled =
    /(\bat\b|\[\s*at\s*\]|\(\s*at\s*\))\s*[a-z0-9-]+\s*((\.|\bdot\b|\[\s*dot\s*\]|\(\s*dot\s*\))\s*[a-z0-9-]+)+/i;
  return at.test(text) || spelled.test(text);
}

const isoOf = (t: number) => new Date(t * 1_000).toISOString().replace(/\.\d{3}Z$/, "Z");
const nonce = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/** The text to sign: `subject` is the key's id (the new key's on an issue, the old one's otherwise). */
export function keyRequestText(
  r: {
    act: KeyAct;
    wallet: string;
    cluster: string;
    subject: string;
    payload: IssuePayload | RotatePayload | RevokePayload;
  },
  at: { issuedAt: number; nonce: string } = { issuedAt: Math.floor(Date.now() / 1_000), nonce: nonce() },
): string {
  return [
    ...["brot.markets wants you to sign a request with your Solana account:", r.wallet, "", STATEMENTS[r.act], ""],
    ...[`Purpose: keys.${r.act}`, "Domain: keys", `Cluster: ${r.cluster}`, `Subject: ${r.subject}`],
    ...[`Payload: ${canonical(r.payload)}`, `Issued At: ${isoOf(at.issuedAt)}`, `Nonce: ${at.nonce}`],
  ].join("\n");
}
