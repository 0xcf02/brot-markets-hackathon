/**
 * Purpose: an API key made in the team panel's browser (Sprint 38): `brot_<id>_<secret>`, the id 12 lowercase hex
 *          characters (6 random bytes, public: the panel and the usage rows name it), the secret 43 base64url
 *          characters (32 random bytes from `crypto.getRandomValues`), and the key's SHA-256 (hex, of its UTF-8), which
 *          is all the ledger ever receives. The key itself lives only in this tab's memory until the person copies it,
 *          and is shown once: no server holds it in clear, even at issue. A 256-bit random secret needs no slow hash and
 *          no pepper. Pure (Web Crypto only), so the browser and the tests run the same code.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */

export type NewKey = { key: string; keyId: string; hash: string };

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

/** The SHA-256 of a key, lowercase hex, as the ledger and the read API compute it. */
export async function keyHashOf(key: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))));
}

/** A new key with its id and hash. */
export async function makeKey(): Promise<NewKey> {
  const keyId = hex(crypto.getRandomValues(new Uint8Array(6)));
  const key = `brot_${keyId}_${base64url(crypto.getRandomValues(new Uint8Array(32)))}`;
  return { key, keyId, hash: await keyHashOf(key) };
}
