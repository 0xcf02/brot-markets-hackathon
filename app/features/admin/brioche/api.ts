/**
 * Purpose: the browser's calls to the board, through the panel's own route (/admin/brioche/api/, same origin, the
 *          session cookie): JSON in and out, never cached, and every failure as the service's refusal shape, in words
 *          (a network failure, or the sign-in page after the session ended, included). From Q2, DELETE, and a file's
 *          upload as raw bytes with its name in X-File-Name.
 * Version: 0.2.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02
 */
"use client";

import { BASE_PATH } from "@/lib/base-path";
import { BRIOCHE } from "./copy";
import type { Refusal } from "./types";

export type Answer<T> = { ok: true; data: T } | { ok: false; status: number; refusal: Refusal };
export type Method = "GET" | "POST" | "PATCH" | "DELETE";

export const apiUrl = (path: string) => `${BASE_PATH}/admin/brioche/api/${path}`;

async function send<T>(method: Method, path: string, body: BodyInit | undefined, headers: Record<string, string>) {
  let answer: Response;
  try {
    answer = await fetch(apiUrl(path), { method, headers, body, cache: "no-store" });
  } catch {
    return { ok: false, status: 0, refusal: { error: "network", message: BRIOCHE.refusals.network } } as Answer<T>;
  }
  const json: unknown = await answer.json().catch(() => undefined);
  if (answer.ok && json !== undefined) return { ok: true, data: json as T } as Answer<T>;
  const refusal = (json as Refusal | undefined)?.message
    ? (json as Refusal)
    : { error: "signed_out", message: answer.redirected ? BRIOCHE.refusals.signed_out : BRIOCHE.refusals.network };
  return { ok: false, status: answer.status, refusal } as Answer<T>;
}

export function api<T>(method: Method, path: string, body?: unknown): Promise<Answer<T>> {
  const json = body === undefined ? undefined : JSON.stringify(body);
  return send<T>(method, path, json, json === undefined ? {} : { "content-type": "application/json" });
}

/** A file's bytes to a card (POST /cards/:id/files). */
export const upload = <T>(cardId: string, file: File): Promise<Answer<T>> =>
  send<T>("POST", `cards/${cardId}/files`, file, {
    "content-type": "application/octet-stream",
    "x-file-name": encodeURIComponent(file.name),
  });
