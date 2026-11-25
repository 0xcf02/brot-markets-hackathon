/**
 * Purpose: what the ledger's API-key tests share (Sprint 38): a key store (in memory unless given), a team wallet on
 *          LEDGER_RECORD_SIGNERS and a viewer off it, the team's routes and the read API's `use` route at a clock the
 *          test moves, a shared secret made at run time (never a real one), and helpers that write, sign and send a
 *          key request for a cluster as the panel's browser does, and a `use` request proven as the read API proves it.
 *          No cluster is reached.
 * Version: 0.2.0 (the fix round: the cluster line, the proven `use`)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { randomBytes } from "node:crypto";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { requestMac } from "../src/keys/mac";
import { keyRequestText, type KeyPurpose } from "../src/keys/request";
import { createKeyPanelRoutes, createKeyUseRoute, KEYS_PANEL_PREFIX } from "../src/keys/routes";
import { KEYS } from "../src/keys/schema";
import { openDomain } from "../src/store";

export const TOKEN = "k".repeat(40);
export const NOW = 1_830_000_000; // 2027-12-28, UTC
export const CLUSTER = "devnet";
export const SECRET = randomBytes(32).toString("hex"); // made at run time
const b58 = getBase58Decoder();
export const hex = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
export const HASH = (c: string) => c.repeat(64);

export async function world(store = openDomain(":memory:", KEYS), member?: KeyPairSigner) {
  const [team, viewer] = await Promise.all([member ?? generateKeyPairSigner(), generateKeyPairSigner()]);
  let now = NOW;
  const deps = {
    store,
    token: TOKEN,
    signers: [team.address],
    voucherAuthority: null,
    cluster: CLUSTER,
    now: () => now,
  };
  const panel = createKeyPanelRoutes(deps);
  const use = createKeyUseRoute(deps, SECRET);
  const call = (path: string, body?: unknown, token = TOKEN) => {
    const url = new URL(`http://127.0.0.1${KEYS_PANEL_PREFIX}${path}`);
    return panel(
      new Request(url.href, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      url,
    );
  };
  const text = (
    key: KeyPairSigner,
    purpose: KeyPurpose,
    subject: string,
    payload: unknown,
    o: { nonce?: string; cluster?: string } = {},
  ) =>
    keyRequestText({
      ...{ purpose, wallet: key.address, cluster: o.cluster ?? CLUSTER, subject, payload },
      ...{ issuedAt: now, nonce: o.nonce ?? hex(16) },
    });
  const signed = async (key: KeyPairSigner, message: string) => ({
    message,
    signature: b58.decode(await signBytes(key.keyPair.privateKey, new TextEncoder().encode(message))),
  });
  const act = async (key: KeyPairSigner, purpose: KeyPurpose, subject: string, payload: unknown) =>
    call(purpose.slice(5), await signed(key, text(key, purpose, subject, payload)));
  /** A `use` as the read API sends it: proven by the secret unless another `secret` (or a whole body) is given. */
  const useHash = (hash: string, o: { secret?: string; ts?: number; nonce?: string; body?: unknown } = {}) => {
    const url = new URL("http://127.0.0.1/v1/keys/use");
    const [ts, nonce] = [o.ts ?? now, o.nonce ?? hex(16)];
    const body = o.body ?? { hash, ts, nonce, mac: requestMac(o.secret ?? SECRET, ts, nonce, hash) };
    return use(new Request(url.href, { method: "POST", body: JSON.stringify(body) }), url);
  };
  const issue = (id: string, hash: string, quota = 3, contact: string | null = "@holder on Discord") =>
    act(team, "keys.issue", id, { hash, label: "Example bot", contact, quota_daily: quota });
  return { store, team, viewer, call, text, signed, act, useHash, issue, tick: (s: number) => (now += s) };
}
