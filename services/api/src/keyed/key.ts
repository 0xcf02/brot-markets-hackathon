/**
 * Purpose: the keyed API's switch and key format (Sprint 38). `API_KEYS_ENABLED` is on only when it is exactly `on`;
 *          anything else, unset included, is off, and off the keyed routes are not mounted at all (routes.ts), so
 *          every keyed path answers as any unknown path does. A key is `brot_<id>_<secret>`: the id 12 lowercase hex
 *          characters (public: the panel and the usage rows name it), the secret 43 base64url characters (32 random
 *          bytes); both made in the team panel's browser, which sends the ledger only the key's SHA-256 (hex, of the
 *          whole key's UTF-8). The API reads it from `Authorization: Bearer <key>` only, hashes it, and never keeps,
 *          logs or forwards the key itself.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { createHash } from "node:crypto";

export const KEYED_PREFIX = "/api/v1/keyed";
export const KEY_PATTERN = /^brot_([0-9a-f]{12})_([A-Za-z0-9_-]{43})$/;

/** Whether the keyed routes are on: `API_KEYS_ENABLED` exactly `on`; any other value, or none, is off. */
export const keysEnabled = (env: Record<string, string | undefined> = process.env): boolean =>
  env.API_KEYS_ENABLED === "on";

/** Whether a path is the keyed API's: its prefix itself, or under it. */
export const isKeyedPath = (path: string): boolean => path === KEYED_PREFIX || path.startsWith(`${KEYED_PREFIX}/`);

/** The SHA-256 of a key, lowercase hex. */
export const keyHash = (key: string): string => createHash("sha256").update(key, "utf8").digest("hex");

/** The key an `Authorization` header presents, as its id and hash; null when absent or not a key's shape. */
export function presentedKey(header: string | null): { keyId: string; hash: string } | null {
  const given = /^bearer +(\S+)$/i.exec(header ?? "")?.[1]; // the scheme is case-insensitive (RFC 9110 §11.1)
  if (given === undefined) return null;
  const parts = KEY_PATTERN.exec(given);
  return parts === null ? null : { keyId: parts[1]!, hash: keyHash(given) };
}
