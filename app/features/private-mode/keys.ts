/**
 * Purpose: the anonymous mode's keys (Privacy Week, 2026-10-20), from one signature of the baker's or creator's main
 *          wallet over a fixed message: the campaign wallet that enters and opens campaigns, and the key of the notes
 *          kept in Cloak's pool. An Ed25519 signature is deterministic, so the same wallet finds the same campaign
 *          wallet and the same notes again on any device, and nothing has to be backed up. Each key has its own
 *          domain, so none can be computed from another, and none is linked to the main wallet on-chain. Pure: no
 *          React, no Cloak; WebCrypto's SHA-256 only, the same in the browser and in Bun.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */

/** What the main wallet signs. Never change a word: a different text derives different wallets. */
export const ANONYMOUS_MESSAGE =
  "Brot Markets anonymous mode\n\n" +
  "Sign to open your anonymous campaign wallet. This signature stays on this device and moves no funds.\n" +
  "Sign this only on brot.markets: anyone holding this signature can spend from your campaign wallet.\n\n" +
  "Version: 1";

/** Above this, Cloak's SOL pool is too small to hide an amount (PRIVACY_PLAN.md §2): the page refuses more. */
export const MAX_SHIELD_LAMPORTS = 100_000_000n;
/** Cloak's minimum deposit (the SDK's MIN_DEPOSIT_LAMPORTS). */
export const MIN_SHIELD_LAMPORTS = 10_000_000n;

/**
 * Cloak's exit fee on `lamports`, 0.005 SOL plus 0.3%: a copy of the SDK's `calculateFeeBigint` for the page's
 * estimate, so the estimate needs no SDK download; keys.test.ts holds it to the SDK's own.
 */
export const estimateExitFee = (lamports: bigint) => 5_000_000n + (lamports * 3n) / 1000n;

const text = new TextEncoder();

async function sha256(...parts: Uint8Array[]): Promise<Uint8Array> {
  const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", joined));
}

const u32 = (value: number) => {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) throw new Error("a wallet index is a u32");
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
};

/** The 32-byte secret behind every key of the mode, from the main wallet's 64-byte signature of the message. */
export async function masterFromSignature(signature: Uint8Array): Promise<Uint8Array> {
  if (signature.length !== 64) throw new Error("an Ed25519 signature is 64 bytes");
  return sha256(text.encode("brot/anonymous/master/v1"), signature);
}

/** The Ed25519 seed of campaign wallet `index` (one wallet per campaign keeps campaigns apart from each other). */
export const campaignWalletSeed = async (master: Uint8Array, index = 0) =>
  sha256(text.encode("brot/anonymous/campaign-wallet/v1"), master, u32(index));

/**
 * The spend key of the notes one wallet keeps in Cloak (the SDK's `deriveUtxoKeypairFromSpendKey` takes it): the
 * main wallet's ("main") and each campaign wallet's (its index) apart, since Cloak registers a viewing key per wallet.
 */
export const noteSpendKey = (master: Uint8Array, scope: "main" | number) =>
  sha256(text.encode(`brot/anonymous/note/v1/${scope === "main" ? "main" : `campaign-${scope}`}`), master);

export const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export function fromHex(hex: string): Uint8Array {
  if (!/^([0-9a-f]{2})*$/.test(hex)) throw new Error("not lowercase hex");
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}
