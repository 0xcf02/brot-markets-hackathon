/**
 * Purpose: the Keys page's writes from the browser (Sprint 38): each act's text written here (request-text.ts), signed
 *          by the signed-in team wallet (`signMessage`, never a transaction), and sent with its signature to the
 *          panel's own route `/admin/ledger/keys/<act>` (same origin, the session cookie), which forwards it to the
 *          ledger; the ledger checks the signature and the signer's place on LEDGER_RECORD_SIGNERS. An issue or a
 *          rotation makes the key here first (key-gen.ts) and sends only its id and hash; the key is returned to the
 *          page to be shown once, and kept nowhere else. On success the page renders again from the server. Every
 *          failure is said in words.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { getBase58Decoder } from "@solana/kit";

import { BASE_PATH } from "@/lib/base-path";
import { makeKey } from "./key-gen";
import { keyRequestText, type KeyAct, type IssuePayload } from "./request-text";

export type KeysState =
  | { step: "idle" }
  | { step: "busy" }
  | { step: "done"; text: string; key?: string }
  | { step: "failed"; message: string };

export function useKeys() {
  const router = useRouter();
  const { publicKey, signMessage } = useWallet();
  const [state, setState] = useState<KeysState>({ step: "idle" });

  const send = useCallback(
    async (act: KeyAct, subject: string, payload: Parameters<typeof keyRequestText>[0]["payload"]) => {
      if (!publicKey || !signMessage)
        throw new Error("Connect the team wallet you signed in with: it must sign messages");
      const message = keyRequestText({ act, wallet: publicKey.toBase58(), subject, payload });
      const signature = getBase58Decoder().decode(await signMessage(new TextEncoder().encode(message)));
      const answer = await fetch(`${BASE_PATH}/admin/ledger/keys/${act}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, signature }),
        cache: "no-store",
      });
      const json = (await answer.json().catch(() => undefined)) as { error?: { message?: string } } | undefined;
      if (!answer.ok || json === undefined)
        throw new Error(json?.error?.message ?? "The ledger did not answer: check your clock and sign in again");
    },
    [publicKey, signMessage],
  );

  const run = useCallback(
    async (work: () => Promise<{ text: string; key?: string }>) => {
      setState({ step: "busy" });
      try {
        setState({ step: "done", ...(await work()) });
        router.refresh();
      } catch (error) {
        setState({ step: "failed", message: error instanceof Error ? error.message : "The act failed" });
      }
    },
    [router],
  );

  return {
    state,
    issue: (fields: Omit<IssuePayload, "hash">) =>
      run(async () => {
        const k = await makeKey();
        await send("issue", k.keyId, { ...fields, hash: k.hash });
        return { text: `Key ${k.keyId} issued.`, key: k.key };
      }),
    rotate: (keyId: string) =>
      run(async () => {
        const k = await makeKey();
        await send("rotate", keyId, { new_key_id: k.keyId, new_hash: k.hash });
        return { text: `Key ${keyId} revoked and replaced by ${k.keyId}.`, key: k.key };
      }),
    revoke: (keyId: string, erase: boolean) =>
      run(async () => {
        await send("revoke", keyId, { erase });
        return { text: erase ? `Key ${keyId} revoked; its label and contact erased.` : `Key ${keyId} revoked.` };
      }),
    clear: () => setState({ step: "idle" }),
  };
}
