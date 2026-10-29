/**
 * Purpose: the Crumbs routes as the site calls them (V5-PROGRAM-SPEC 1.0.5 §9.3; Sprint 32's ledger, carried by the
 *          read API since Sprint 34): ask for the exact text a wallet signs, sign it in the wallet (never a key here),
 *          send the text and its signature back, and read the balance the ledger answers only to that wallet. Each
 *          answer is checked against the shared schemas (@brot/sdk/schemas) before it is shown. The request names the
 *          wallet only in its body, to the read API's POST route, which keeps nothing; no answer is cached or stored.
 *          Before the wallet signs, the text must be the ledger's balance read for this wallet on brot.markets (its
 *          domain line, the wallet, the balance statement and the URI), never a redemption or another site's text.
 * Version: 0.2.0 (the review round: the text's domain and purpose checked; 0.1.0, built)
 * Sprint:  34 (the site for v5)
 */
import { getBase58Decoder } from "@solana/kit";
import { CrumbsBalanceSchema, CrumbsChallengeSchema, type CrumbsBalance } from "@brot/sdk/schemas";

import { API_BASE, ApiError, type FetchLike } from "@/lib/api-client";

/** The wallet adapter's `signMessage`: the wallet signs the exact bytes, and the page never sees a key. */
export type SignMessage = (message: Uint8Array) => Promise<Uint8Array>;

async function post(fetchFn: FetchLike, base: string, route: string, body: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(`${base.replace(/\/+$/, "")}/api/v1/crumbs/${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError("unreachable", 0, "the read API did not answer");
  }
  const json = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  if (!response.ok) throw new ApiError(json?.error?.code ?? "http_error", response.status, json?.error?.message ?? "");
  return json;
}

/** The ledger's balance read for `wallet` (services/ledger/src/crumbs/challenges.ts), up to its URI line. */
export const isBalanceText = (message: string, wallet: string): boolean =>
  message.startsWith(
    `brot.markets wants you to sign in with your Solana account:\n${wallet}\n\nShow my Crumbs balance.\n\nURI: https://brot.markets\n`,
  );

/** The wallet's Crumbs, after the wallet signed the ledger's text; throws `ApiError` on any refusal. */
export async function readCrumbs(a: {
  wallet: string;
  signMessage: SignMessage;
  fetch?: FetchLike;
  base?: string;
}): Promise<CrumbsBalance> {
  const fetchFn: FetchLike = a.fetch ?? ((input, init) => fetch(input, init));
  const base = a.base ?? API_BASE;
  const challenge = CrumbsChallengeSchema.parse(await post(fetchFn, base, "challenge", { purpose: "balance", wallet: a.wallet }));
  if (!isBalanceText(challenge.message, a.wallet))
    throw new ApiError("wrong_text", 0, "the text to sign is not this wallet's Crumbs balance read on brot.markets");
  const signature = await a.signMessage(new TextEncoder().encode(challenge.message));
  const signed = { message: challenge.message, signature: getBase58Decoder().decode(signature) };
  const balance = CrumbsBalanceSchema.parse(await post(fetchFn, base, "balance", signed));
  if (balance.wallet !== a.wallet) throw new ApiError("wrong_wallet", 0, "the answer names another wallet");
  return balance;
}
