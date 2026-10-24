/**
 * Purpose: the admin panel's two sealed values, on the server only: a sign-in challenge (a wallet, a nonce and five
 *          minutes) and a session (a wallet and eight hours). Each is its JSON, base64url, then an HMAC-SHA256 of it
 *          under ADMIN_SESSION_SECRET, checked in constant time; a value of the other kind, expired, issued in the
 *          future or altered by one byte opens to nothing. Nothing in it is secret (the browser may read the wallet):
 *          the seal is what makes it the server's.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type Kind = "challenge" | "session";
export type Sealed = { k: Kind; w: string; iat: number; exp: number; n?: string };

/** How long a challenge may wait for its signature, and how long a session lasts, in seconds. */
export const CHALLENGE_SECONDS = 300;
export const SESSION_SECONDS = 8 * 3_600;
/** A clock this far ahead of the server's is tolerated on `iat`, in seconds. */
const SKEW = 60;

const mac = (body: string, secret: string) =>
  createHmac("sha256", secret).update(`brot-admin.v1.${body}`).digest("base64url");

export function seal(value: Sealed, secret: string): string {
  const body = Buffer.from(JSON.stringify(value)).toString("base64url");
  return `v1.${body}.${mac(body, secret)}`;
}

const isSealed = (v: unknown): v is Sealed => {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    (s.k === "challenge" || s.k === "session") &&
    typeof s.w === "string" &&
    Number.isSafeInteger(s.iat) &&
    Number.isSafeInteger(s.exp) &&
    (s.n === undefined || typeof s.n === "string")
  );
};

/** The value sealed in `token` when it is of `kind`, unaltered and current at `now` (Unix seconds); else null. */
export function open(token: string | undefined, kind: Kind, secret: string, now: number): Sealed | null {
  const parts = (token ?? "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const [, body, tag] = parts;
  const want = Buffer.from(mac(body, secret));
  const got = Buffer.from(tag);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!isSealed(value) || value.k !== kind) return null;
  if (value.iat > now + SKEW || value.exp <= now) return null;
  return value;
}
