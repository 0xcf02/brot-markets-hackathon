/**
 * Purpose: one change to the bot from the browser: the request to the panel's own route under /admin/bot/ (same origin,
 *          the session cookie; the route checks both and talks to the bot), its state (idle, busy, done with the answer,
 *          failed with a sentence and the field it names), and on success a fresh render of the page from the server
 *          (router.refresh), so what is shown is what the bot now holds; a write that leaves the page (a deletion) asks
 *          for none. An answer that is not JSON (the sign-in page, after a session ended) is said in words.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

import { BASE_PATH } from "@/lib/base-path";
import { NETWORK_FAILURE, REFUSALS } from "./copy";

export type WriteState =
  | { step: "idle" }
  | { step: "busy" }
  | { step: "done"; data: unknown }
  | { step: "failed"; message: string; field: string | null };

type Refusal = { error?: { message?: string; field?: string } };

export function useBotWrite() {
  const router = useRouter();
  const [state, setState] = useState<WriteState>({ step: "idle" });

  const send = useCallback(
    async (method: "POST" | "PUT" | "DELETE", path: `/${string}`, body?: unknown, refresh = true): Promise<boolean> => {
      setState({ step: "busy" });
      let answer: Response;
      try {
        answer = await fetch(`${BASE_PATH}/admin/bot${path}`, {
          method,
          headers: body === undefined ? undefined : { "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
          cache: "no-store",
        });
      } catch {
        setState({ step: "failed", message: NETWORK_FAILURE, field: null });
        return false;
      }
      const json: unknown = answer.status === 204 ? null : await answer.json().catch(() => undefined);
      if (!answer.ok || json === undefined) {
        const error = (json as Refusal | undefined)?.error;
        const message = error?.message ?? (answer.redirected ? REFUSALS.signed_out : NETWORK_FAILURE);
        setState({ step: "failed", message, field: error?.field ?? null });
        return false;
      }
      setState({ step: "done", data: json });
      if (refresh) router.refresh();
      return true;
    },
    [router],
  );

  const reset = useCallback(() => setState({ step: "idle" }), []);
  return { state, send, reset };
}
