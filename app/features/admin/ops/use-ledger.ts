/**
 * Purpose: the panel's writes to the ledger from the browser (Sprint 33): a record asks the ledger for its exact text
 *          (the draft), has the signed-in team wallet sign it (`signMessage`, never a transaction), and sends the text,
 *          the wallet and the signature; a signed request (a subject's private fields, the voucher batch's lines) does
 *          the same with the request's text. Every call goes to the panel's own route (/admin/ledger/, same origin, the
 *          session cookie), which forwards it; on a write's success the page is rendered again from the server
 *          (router.refresh), so what is shown is what the ledger now holds. Every failure is said in words.
 *          Since the fix round a draft is read back and compared with the form before the wallet signs (draft-check.ts).
 * Version: 0.2.0 (the fix round: the draft checked)
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { getBase58Decoder } from "@solana/kit";

import { BASE_PATH } from "@/lib/base-path";
import { draftMismatch } from "./draft-check";

export type LedgerState =
  { step: "idle" } | { step: "busy" } | { step: "done"; data: unknown } | { step: "failed"; message: string };
export type Domain = "bd" | "sponsors" | "levain";

async function post(path: string, body: unknown): Promise<unknown> {
  const answer = await fetch(`${BASE_PATH}/admin/ledger/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const json: unknown = await answer.json().catch(() => undefined);
  if (!answer.ok || json === undefined) {
    const message = (json as { error?: { message?: string } } | undefined)?.error?.message;
    throw new Error(
      message ?? (answer.redirected ? "Your team session ended: sign in again" : "The ledger did not answer"),
    );
  }
  return json;
}

export function useLedger() {
  const router = useRouter();
  const { publicKey, signMessage } = useWallet();
  const [state, setState] = useState<LedgerState>({ step: "idle" });

  const signed = useCallback(
    async (text: string) => {
      if (!publicKey || !signMessage)
        throw new Error("Connect the team wallet you signed in with: it must sign messages");
      return getBase58Decoder().decode(await signMessage(new TextEncoder().encode(text)));
    },
    [publicKey, signMessage],
  );

  const run = useCallback(
    async (work: () => Promise<unknown>, refresh = true): Promise<unknown> => {
      setState({ step: "busy" });
      try {
        const data = await work();
        setState({ step: "done", data });
        if (refresh) router.refresh();
        return data;
      } catch (error) {
        setState({ step: "failed", message: error instanceof Error ? error.message : "The write failed" });
        return null;
      }
    },
    [router],
  );

  /** Drafts, signs and writes one record; `subject: "new"` takes the registry's next id. */
  const record = useCallback(
    (domain: Domain, kind: string, subject: string, body: unknown) =>
      run(async () => {
        const draft = (await post(`records/${domain}/draft`, { kind, subject, body })) as {
          message: string;
          subject: string;
        };
        // Read back before signing (the fix round): the text must be exactly what the form asked for.
        const mismatch = draftMismatch(draft.message, { domain, kind, subject, body });
        if (mismatch !== null) throw new Error(`Not signed: ${mismatch}`);
        const signature = await signed(draft.message);
        const written = (await post(`records/${domain}`, {
          message: draft.message,
          signer: publicKey!.toBase58(),
          signature,
        })) as object;
        return { ...written, subject: draft.subject };
      }),
    [run, signed, publicKey],
  );

  /** A signed request to `path`: its text from the ledger, signed, then sent. */
  const request = useCallback(
    (path: string, ask: { purpose: string; domain: string; subject: string; payload: unknown }, refresh = true) =>
      run(async () => {
        const { message } = (await post("requests", { ...ask, wallet: publicKey?.toBase58() ?? "" })) as {
          message: string;
        };
        return post(path, { message, signature: await signed(message) });
      }, refresh),
    [run, signed, publicKey],
  );

  return { state, record, request, reset: () => setState({ step: "idle" }) };
}

/** A write's state in words, under its form. */
export function ledgerNote(state: LedgerState): { tone: "info" | "danger"; text: string } | null {
  if (state.step === "failed") return { tone: "danger", text: state.message };
  if (state.step === "done") return { tone: "info", text: "Signed and recorded in the ledger." };
  return null;
}
