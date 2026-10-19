/**
 * Purpose: the team's sign-in in the browser: asks the server for a challenge for the connected wallet, has the wallet
 *          sign the exact message the server wrote (`signMessage`, never a transaction), sends the signature back and,
 *          once the session cookie is set, opens the page that was asked for. Signing out clears the cookie and leaves
 *          the panel. Every step's failure is said in words (copy.ts), never swallowed.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";

import { BASE_PATH } from "@/lib/base-path";
import { ADMIN, SIGN_IN_FAILURES } from "../copy";

export type SignInStep = "idle" | "asking" | "signing" | "checking" | "done" | { failed: string };

/** A route under the panel, or the panel's home: `next` never leaves /admin (no open redirect). */
export const panelPath = (next: string | null | undefined): string =>
  next && /^\/admin(\/[\w-]+)*$/.test(next) && !next.startsWith("/admin/sign-in") ? next : "/admin";

const url = (path: string) => `${BASE_PATH}/admin/auth/${path}`;

async function post(path: string, body: unknown): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  const answer = await fetch(url(path), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { ok: answer.ok, json: ((await answer.json().catch(() => ({}))) ?? {}) as Record<string, unknown> };
}

const failureOf = (json: Record<string, unknown>) => {
  const code = (json.error as { code?: string } | undefined)?.code ?? "";
  return SIGN_IN_FAILURES[code] ?? ADMIN.signIn.failed;
};

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

export function useAdminSignIn() {
  const { publicKey, signMessage } = useWallet();
  const router = useRouter();
  const [step, setStep] = useState<SignInStep>("idle");

  const signIn = useCallback(
    async (next: string) => {
      if (!publicKey) return;
      if (!signMessage) return setStep({ failed: ADMIN.signIn.cannotSign });
      setStep("asking");
      try {
        const challenge = await post("challenge", { wallet: publicKey.toBase58() });
        if (!challenge.ok || typeof challenge.json.message !== "string")
          return setStep({ failed: failureOf(challenge.json) });
        setStep("signing");
        let signature: Uint8Array;
        try {
          signature = await signMessage(new TextEncoder().encode(challenge.json.message));
        } catch {
          return setStep({ failed: ADMIN.signIn.refused });
        }
        setStep("checking");
        const session = await post("session", { signature: base64(signature) });
        if (!session.ok) return setStep({ failed: failureOf(session.json) });
        setStep("done");
        router.replace(panelPath(next));
        router.refresh();
      } catch {
        setStep({ failed: ADMIN.signIn.failed });
      }
    },
    [publicKey, signMessage, router],
  );

  const signOut = useCallback(async () => {
    await fetch(url("session"), { method: "DELETE" }).catch(() => undefined);
    router.replace("/");
    router.refresh();
  }, [router]);

  return { step, signIn, signOut, canSign: Boolean(signMessage) };
}
