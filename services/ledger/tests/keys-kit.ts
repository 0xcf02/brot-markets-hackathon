/**
 * Purpose: what the ledger's API-key tests share (Sprint 38): a key store (in memory unless given), a team wallet on
 *          LEDGER_RECORD_SIGNERS and a viewer off it, the team's routes and the read API's `use` route at a clock the
 *          test moves, and helpers that write, sign and send a key request as the panel's browser does. No cluster.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { keyRequestText, type KeyPurpose } from "../src/keys/request";
import { createKeyPanelRoutes, createKeyUseRoute, KEYS_PANEL_PREFIX } from "../src/keys/routes";
import { KEYS } from "../src/keys/schema";
import { openDomain } from "../src/store";

export const TOKEN = "k".repeat(40);
export const NOW = 1_830_000_000; // 2027-12-28, UTC
const b58 = getBase58Decoder();
export const hex = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
export const HASH = (c: string) => c.repeat(64);

export async function world(store = openDomain(":memory:", KEYS), member?: KeyPairSigner) {
  const [team, viewer] = await Promise.all([member ?? generateKeyPairSigner(), generateKeyPairSigner()]);
  let now = NOW;
  const deps = { store, token: TOKEN, signers: [team.address], voucherAuthority: null, now: () => now };
  const panel = createKeyPanelRoutes(deps);
  const use = createKeyUseRoute(deps);
  const call = (path: string, body?: unknown, token = TOKEN) => {
    const url = new URL(`http://127.0.0.1${KEYS_PANEL_PREFIX}${path}`);
    return panel(
      new Request(url, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      url,
    );
  };
  const text = (key: KeyPairSigner, purpose: KeyPurpose, subject: string, payload: unknown, nonce = hex(16)) =>
    keyRequestText({ purpose, wallet: key.address, subject, payload, issuedAt: now, nonce });
  const signed = async (key: KeyPairSigner, message: string) => ({
    message,
    signature: b58.decode(await signBytes(key.keyPair.privateKey, new TextEncoder().encode(message))),
  });
  const act = async (key: KeyPairSigner, purpose: KeyPurpose, subject: string, payload: unknown) =>
    call(purpose.slice(5), await signed(key, text(key, purpose, subject, payload)));
  const useHash = (hash: string) => {
    const url = new URL("http://127.0.0.1/v1/keys/use");
    return use(new Request(url, { method: "POST", body: JSON.stringify({ hash }) }), url);
  };
  const issue = (id: string, hash: string, quota = 3, contact: string | null = "@holder on Discord") =>
    act(team, "keys.issue", id, { hash, label: "Example bot", contact, quota_daily: quota });
  return { store, team, viewer, call, text, signed, act, useHash, issue, tick: (s: number) => (now += s) };
}
