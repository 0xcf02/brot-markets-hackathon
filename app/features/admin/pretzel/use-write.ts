/**
 * Purpose: one change to Pretzel from the browser: the request to the panel's own route under /admin/pretzel-api/
 *          (same origin, the session cookie; the route checks both and talks to Pretzel), its state in the Bot-Discord
 *          tab's shape (so its WriteResult line serves here too), and on success a fresh render from the server.
 * Version: 0.2.0 (PUT)
 * Sprint:  Pretzel F1 (2026-11-01), F2 (2026-11-02)
 */
"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

import { BASE_PATH } from "@/lib/base-path";
import type { WriteState } from "../discord/use-bot-write";
import { NETWORK_FAILURE, REFUSALS } from "./copy";

type Refusal = { error?: { message?: string; field?: string } };

export function usePretzelWrite() {
  const router = useRouter();
  const [state, setState] = useState<WriteState>({ step: "idle" });

  const send = useCallback(
    async (method: "POST" | "PUT" | "PATCH" | "DELETE", path: `/${string}`, body?: unknown): Promise<boolean> => {
      setState({ step: "busy" });
      let answer: Response;
      try {
        answer = await fetch(`${BASE_PATH}/admin/pretzel-api${path}`, {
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
      router.refresh();
      return true;
    },
    [router],
  );

  return { state, send };
}
