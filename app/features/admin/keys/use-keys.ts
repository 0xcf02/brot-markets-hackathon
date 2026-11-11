/**
 * Purpose: the Keys page's writes from the browser (Sprint 38): each act's text written here (request-text.ts), signed
 *          by the signed-in team wallet (`signMessage`, never a transaction), and sent with its signature to the
 *          panel's own route `/admin/ledger/keys/<act>` (same origin, the session cookie), which forwards it to the
 *          ledger; the ledger checks the signature and the signer's place on LEDGER_RECORD_SIGNERS. An issue or a
 *          rotation makes the key here first (key-gen.ts) and sends only its id and hash; the key is returned to the
 *          page to be shown once, and kept nowhere else. On success the page renders again from the server. Every
 *          failure is said in words. Since the fix round every text names the panel's cluster, and an erase whose
 *          checkpoint failed is said as such.
 * Version: 0.2.0 (the fix round: the cluster, the checkpoint's result)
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
  | { step: "done"; text: string; key?: string; warn?: string }
  | { step: "failed"; message: string };

/** The panel's cluster (its settings' chain) goes into every signed text; the ledger refuses another. */
export function useKeys(cluster: string) {
  const router = useRouter();
  const { publicKey, signMessage } = useWallet();
  const [state, setState] = useState<KeysState>({ step: "idle" });

  const send = useCallback(
    async (act: KeyAct, subject: string, payload: Parameters<typeof keyRequestText>[0]["payload"]) => {
      if (!publicKey || !signMessage)
        throw new Error("Connect the team wallet you signed in with: it must sign messages");
      const message = keyRequestText({ act, wallet: publicKey.toBase58(), cluster, subject, payload });
      const signature = getBase58Decoder().decode(await signMessage(new TextEncoder().encode(message)));
      const answer = await fetch(`${BASE_PATH}/admin/ledger/keys/${act}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, signature }),
        cache: "no-store",
      });
      const json = (await answer.json().catch(() => undefined)) as
        { error?: { message?: string }; checkpointed?: boolean | null } | undefined;
      if (!answer.ok || json === undefined)
        throw new Error(json?.error?.message ?? "The ledger did not answer: check your clock and sign in again");
      return json;
    },
    [publicKey, signMessage, cluster],
  );

  const run = useCallback(
    async (work: () => Promise<{ text: string; key?: string; warn?: string }>) => {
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
        const answer = await send("revoke", keyId, { erase });
        if (!erase) return { text: `Key ${keyId} revoked.` };
        // The fix round: an erase whose checkpoint failed is said, never reported as done.
        const warn =
          answer.checkpointed === false
            ? "The label and contact are erased from the records, but the file's old pages could not be cleared yet (a reader held them); the hourly purge retries."
            : undefined;
        return { text: `Key ${keyId}: its label and contact erased.`, warn };
      }),
    clear: () => setState({ step: "idle" }),
  };
}
