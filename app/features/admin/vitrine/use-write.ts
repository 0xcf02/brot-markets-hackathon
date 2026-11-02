/**
 * Purpose: one change to the outreach from the browser: the request to the panel's own route under /admin/vitrine-api/
 *          (same origin, the session cookie; the route checks both and talks to Vitrine), its state (idle, busy, done,
 *          failed with a sentence), and on success a fresh render of the page from the server (router.refresh), so
 *          what is shown is what the database now holds. An answer that is not JSON (the sign-in page, after a session
 *          ended) is said in words.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

import { BASE_PATH } from "@/lib/base-path";
import { NETWORK_FAILURE, REFUSALS } from "./copy";

export type WriteState =
  { step: "idle" } | { step: "busy" } | { step: "done"; data: unknown } | { step: "failed"; message: string };

export function useVitrineWrite() {
  const router = useRouter();
  const [state, setState] = useState<WriteState>({ step: "idle" });

  const send = useCallback(
    async (path: `/${string}`, body: unknown): Promise<boolean> => {
      setState({ step: "busy" });
      let answer: Response;
      try {
        answer = await fetch(`${BASE_PATH}/admin/vitrine-api${path}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          cache: "no-store",
        });
      } catch {
        setState({ step: "failed", message: NETWORK_FAILURE });
        return false;
      }
      const json: unknown = await answer.json().catch(() => undefined);
      if (!answer.ok || json === undefined) {
        const message = (json as { error?: { message?: string } } | undefined)?.error?.message;
        setState({ step: "failed", message: message ?? (answer.redirected ? REFUSALS.signed_out : NETWORK_FAILURE) });
        return false;
      }
      setState({ step: "done", data: json });
      router.refresh();
      return true;
    },
    [router],
  );

  return { state, send, reset: useCallback(() => setState({ step: "idle" }), []) };
}
