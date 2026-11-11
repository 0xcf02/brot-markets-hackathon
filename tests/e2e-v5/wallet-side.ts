/**
 * Purpose: the test process's half of the injected wallet (Sprint 36 lane s36b): opens a page with the wallet of one of
 *          the run's local keys, and answers each call with that key: a message signed as is (ed25519), a transaction's
 *          missing signature added (the other signers' kept), or the transaction signed and sent to the local surfnet,
 *          its signature recorded so the pass can read the landed transaction's meta (fees, balances) afterwards.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import type { Page } from "@playwright/test";
import {
  getBase58Encoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
  getTransactionEncoder,
} from "@solana/kit";
import { signBytes, type KeyPairSigner } from "@solana/kit";

import { rpc, signer } from "./kit";
import { injectWallet } from "./wallet";

export type Wallet = { name: string; key: KeyPairSigner; sent: string[]; refuse: { next: boolean } };

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const unb64 = (text: string) => new Uint8Array(Buffer.from(text, "base64"));

async function signWire(key: KeyPairSigner, wire: Uint8Array): Promise<Uint8Array> {
  const tx = getTransactionDecoder().decode(wire);
  const [signatures] = await key.signTransactions([tx as never]);
  const merged = { ...tx, signatures: { ...tx.signatures, ...signatures } };
  return new Uint8Array(getTransactionEncoder().encode(merged));
}

/** Sends a signed wire transaction to the surfnet and waits until it is confirmed (or 30 s). */
async function sendWire(wire: Uint8Array): Promise<string> {
  const tx = getTransactionDecoder().decode(wire);
  const signature = getSignatureFromTransaction(tx);
  await rpc.call("sendTransaction", [b64(wire), { encoding: "base64", preflightCommitment: "confirmed" }]);
  for (let i = 0; i < 120; i++) {
    const status = (await rpc.call<any>("getSignatureStatuses", [[signature]])).value[0];
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") break;
    await new Promise((done) => setTimeout(done, 250));
  }
  return signature;
}

const current = new WeakMap<Page, { w: Wallet }>();

/**
 * Installs the wallet of key `name` in `page`, effective at the next navigation; every signature sent lands in `sent`.
 * A page that had another key keeps its one binding and its one wallet, now answering with this key.
 */
export async function withWallet(page: Page, name: string): Promise<Wallet> {
  const key = await signer(name);
  const w: Wallet = { name, key, sent: [], refuse: { next: false } };
  const account = { address: key.address, publicKey: Array.from(getBase58Encoder().encode(key.address)) };
  await page.addInitScript((a) => ((window as unknown as { __qaAccount: unknown }).__qaAccount = a), account);
  const holder = current.get(page);
  if (holder) {
    holder.w = w;
    return w;
  }
  current.set(page, { w });
  await page.exposeFunction("__qaWallet", async (op: string, data: string) => answer(current.get(page)!.w, op, data));
  await page.addInitScript(injectWallet, account);
  return w;
}

async function answer(w: Wallet, op: string, data: string): Promise<string> {
  const key = w.key;
  {
    if (w.refuse.next) {
      w.refuse.next = false;
      throw new Error("User rejected the request.");
    }
    const bytes = unb64(data);
    if (op === "signMessage") return b64(new Uint8Array(await signBytes(key.keyPair.privateKey, bytes)));
    const signed = await signWire(key, bytes);
    if (op === "sign") return b64(signed);
    const signature = await sendWire(signed);
    w.sent.push(signature);
    return b64(new Uint8Array(getBase58Encoder().encode(signature)));
  }
}

/** Picks the QA wallet in the "Connect a wallet" list that any Connect button opens. */
export async function pickWallet(page: Page) {
  await page
    .getByRole("dialog", { name: "Connect a wallet" })
    .getByRole("button", { name: /QA Test Wallet/ })
    .click();
}
