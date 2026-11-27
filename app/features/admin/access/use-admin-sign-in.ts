/**
 * Purpose: the team's sign-in in the browser: asks the server for a challenge for the connected wallet, has the wallet
 *          sign the exact message the server wrote (`signMessage`, never a transaction), sends the signature back and,
 *          once the session cookie is set, opens the page that was asked for. Signing out clears the cookie and leaves
 *          the panel. Both are full page loads, never the client router: Next prefetches the "Admin" link before the
 *          sign-in, keeps the redirect the server answered then, and a soft navigation replayed it (found live on
 *          2026-10-19: the signature went through and the page stayed on the sign-in until a reload). Every step's
 *          failure is said in words (copy.ts), never swallowed; a rate limit's says how long to wait (its Retry-After).
 * Version: 0.2.1 (the rate limit's wait in words; 0.2.0, full page loads after signing in and out)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); security hardening, 2026-11-17
 */
"use client";

import { useCallback, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { BASE_PATH } from "@/lib/base-path";
import { ADMIN, signInFailure } from "../copy";

export type SignInStep = "idle" | "asking" | "signing" | "checking" | "done" | { failed: string };

/** A route under the panel, or the panel's home: `next` never leaves /admin (no open redirect). */
export const panelPath = (next: string | null | undefined): string =>
  next && /^\/admin(\/[\w-]+)*$/.test(next) && !next.startsWith("/admin/sign-in") ? next : "/admin";

const url = (path: string) => `${BASE_PATH}/admin/auth/${path}`;

type Answer = { ok: boolean; json: Record<string, unknown>; retryAfter: string | null };

async function post(path: string, body: unknown): Promise<Answer> {
  const answer = await fetch(url(path), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = ((await answer.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  return { ok: answer.ok, json, retryAfter: answer.headers.get("retry-after") };
}

const failureOf = ({ json, retryAfter }: Answer) =>
  signInFailure((json.error as { code?: string } | undefined)?.code ?? "", retryAfter);

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** A full load that takes the current page's place in the history: the new cookie goes, nothing cached is reused. */
const load = (path: string) => window.location.replace(`${BASE_PATH}${path}`);

export function useAdminSignIn() {
  const { publicKey, signMessage } = useWallet();
  const [step, setStep] = useState<SignInStep>("idle");

  const signIn = useCallback(
    async (next: string) => {
      if (!publicKey) return;
      if (!signMessage) return setStep({ failed: ADMIN.signIn.cannotSign });
      setStep("asking");
      try {
        const challenge = await post("challenge", { wallet: publicKey.toBase58() });
        if (!challenge.ok || typeof challenge.json.message !== "string")
          return setStep({ failed: failureOf(challenge) });
        setStep("signing");
        let signature: Uint8Array;
        try {
          signature = await signMessage(new TextEncoder().encode(challenge.json.message));
        } catch {
          return setStep({ failed: ADMIN.signIn.refused });
        }
        setStep("checking");
        const session = await post("session", { signature: base64(signature) });
        if (!session.ok) return setStep({ failed: failureOf(session) });
        setStep("done");
        load(panelPath(next));
      } catch {
        setStep({ failed: ADMIN.signIn.failed });
      }
    },
    [publicKey, signMessage],
  );

  const signOut = useCallback(async () => {
    await fetch(url("session"), { method: "DELETE" }).catch(() => undefined);
    load("/");
  }, []);

  return { step, signIn, signOut, canSign: Boolean(signMessage) };
}
