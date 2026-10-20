/**
 * Purpose: the admin panel's sign-in, as the two route handlers run it (app/admin/auth/), without Next: a challenge
 *          for a wallet on the team's list (a random nonce, sealed with the wallet for five minutes, and the message
 *          it must sign), then the signature checked over the server's own copy of that message, the nonce spent once,
 *          and a session sealed for eight hours. A wallet off the list never gets a challenge; a signature by another
 *          wallet, over another text, late, or sent twice opens nothing.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 *
 * Spent nonces live in this process's memory, which is enough for the one `next start` the site runs (brot-site): a
 * restart forgets them, and a challenge older than five minutes is refused anyway.
 */
import { randomBytes } from "node:crypto";

import { ADMIN_WALLETS, isAdminWallet } from "./allowlist";
import { verifyWalletSignature } from "./ed25519";
import { signInMessage } from "./message";
import type { AdminSettings } from "./settings";
import { CHALLENGE_SECONDS, open, seal, SESSION_SECONDS, type Sealed } from "./token";

export type Refused = { ok: false; status: 400 | 401 | 403; code: string; message: string };
const refuse = (status: Refused["status"], code: string, message: string): Refused => ({
  ok: false,
  status,
  code,
  message,
});

const spent = new Map<string, number>();

/** Spends `nonce` (valid until `exp`) once; false when it was spent already. */
export function spendNonce(nonce: string, exp: number, now: number): boolean {
  for (const [n, until] of spent) if (until <= now) spent.delete(n);
  if (spent.has(nonce)) return false;
  spent.set(nonce, exp);
  return true;
}

const messageOf = (s: AdminSettings, c: Sealed) =>
  signInMessage({
    origin: s.origin,
    path: `${s.basePath}/admin`,
    wallet: c.w,
    chain: s.chain,
    nonce: c.n ?? "",
    issuedAt: c.iat,
    expiresAt: c.exp,
  });

export function issueChallenge(
  s: AdminSettings,
  wallet: unknown,
  now: number,
  list: readonly string[] = ADMIN_WALLETS,
  nonce: string = randomBytes(16).toString("hex"),
): { ok: true; token: string; message: string; expiresAt: number } | Refused {
  if (typeof wallet !== "string" || !isAdminWallet(wallet, list))
    return refuse(403, "not_on_team", "This wallet is not on the team's list");
  const challenge: Sealed = { k: "challenge", w: wallet, n: nonce, iat: now, exp: now + CHALLENGE_SECONDS };
  return { ok: true, token: seal(challenge, s.secret), message: messageOf(s, challenge), expiresAt: challenge.exp };
}

/** 64 bytes from standard base64, or null. */
function signatureBytes(body: unknown): Uint8Array | null {
  const text = (body as { signature?: unknown } | null)?.signature;
  if (typeof text !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(text)) return null;
  const bytes = Buffer.from(text, "base64");
  return bytes.length === 64 ? new Uint8Array(bytes) : null;
}

export function completeSignIn(
  s: AdminSettings,
  challengeToken: string | undefined,
  body: unknown,
  now: number,
  list: readonly string[] = ADMIN_WALLETS,
  spend: typeof spendNonce = spendNonce,
): { ok: true; wallet: string; token: string; expiresAt: number } | Refused {
  const challenge = open(challengeToken, "challenge", s.secret, now);
  if (!challenge || !challenge.n) return refuse(401, "challenge_expired", "Start again: the sign-in request expired");
  if (!isAdminWallet(challenge.w, list)) return refuse(403, "not_on_team", "This wallet is not on the team's list");
  const signature = signatureBytes(body);
  if (!signature) return refuse(400, "bad_signature", "The signature is not 64 bytes of base64");
  const message = new TextEncoder().encode(messageOf(s, challenge));
  if (!verifyWalletSignature(challenge.w, message, signature))
    return refuse(401, "bad_signature", "The signature does not match this wallet and message");
  if (!spend(challenge.n, challenge.exp, now)) return refuse(401, "challenge_used", "This sign-in request was used");
  const exp = now + SESSION_SECONDS;
  return {
    ok: true,
    wallet: challenge.w,
    token: seal({ k: "session", w: challenge.w, iat: now, exp }, s.secret),
    expiresAt: exp,
  };
}
