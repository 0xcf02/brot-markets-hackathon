/**
 * Purpose: the browser's calls to the board, through the panel's own route (/admin/brioche/api/, same origin, the
 *          session cookie): JSON in and out, never cached, and every failure as the service's refusal shape, in words
 *          (a network failure, or the sign-in page after the session ended, included).
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
"use client";

import { BASE_PATH } from "@/lib/base-path";
import { BRIOCHE } from "./copy";
import type { Refusal } from "./types";

export type Answer<T> = { ok: true; data: T } | { ok: false; status: number; refusal: Refusal };

export const apiUrl = (path: string) => `${BASE_PATH}/admin/brioche/api/${path}`;

export async function api<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<Answer<T>> {
  let answer: Response;
  try {
    answer = await fetch(apiUrl(path), {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return { ok: false, status: 0, refusal: { error: "network", message: BRIOCHE.refusals.network } };
  }
  const json: unknown = await answer.json().catch(() => undefined);
  if (answer.ok && json !== undefined) return { ok: true, data: json as T };
  const refusal = (json as Refusal | undefined)?.message
    ? (json as Refusal)
    : { error: "signed_out", message: answer.redirected ? BRIOCHE.refusals.signed_out : BRIOCHE.refusals.network };
  return { ok: false, status: answer.status, refusal };
}
