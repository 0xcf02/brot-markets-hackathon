/**
 * Purpose: the one door from the site's server to the Discord bot's admin API (ADMIN-API.md): `${ADMIN_BOT_URL}
 *          /internal/admin${path}` on loopback, the token as a bearer, the actor on every write, JSON in and out, never
 *          cached, within 4 seconds for a read and 10 for a write (a write waits on Discord). The answer is checked
 *          against its schema before it is used, and a failure is named, never thrown: not configured, unreachable,
 *          refused (the token, or the bot without one: the server's settings), malformed (another contract), or
 *          rejected (the bot's 400, 404, 409 or 502, with its own short message and the field it names). Neither the
 *          URL nor the token ever appears in a failure. Server code only, called by load.ts and write.ts; it takes the
 *          service and fetch as arguments so the tests need no network.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import type { z } from "zod";

import type { PrivateService } from "../access/settings";
import { ACTOR_HEADER, actorHeader } from "./actor";
import { BotErrorSchema } from "./schemas";

export type BotFailure = {
  ok: false;
  reason: "not_configured" | "unreachable" | "refused" | "malformed" | "rejected";
  /** The bot's HTTP status; null when there was no answer. */
  status: number | null;
  /** For a log line or a small print: a status, an error's name or a schema path. Never the URL or the token. */
  detail: string;
  /** The bot's own sentence, for a rejection. */
  message: string | null;
  field: string | null;
};
export type BotResult<T> = { ok: true; data: T } | BotFailure;

export type BotCall = { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; actor?: string };

const READ_MS = 4_000;
const WRITE_MS = 10_000;
/** The statuses whose body carries `{ error, field?, message }` about the request itself. */
const REJECTIONS = new Set([400, 404, 409, 502]);

const fail = (reason: BotFailure["reason"], detail: string, more: Partial<BotFailure> = {}): BotFailure => ({
  ok: false,
  reason,
  status: null,
  detail,
  message: null,
  field: null,
  ...more,
});

export async function callBot<T>(
  bot: PrivateService | null,
  path: `/${string}`,
  schema: z.ZodType<T>,
  call: BotCall = {},
  fetcher: typeof fetch = fetch,
): Promise<BotResult<T>> {
  if (!bot) return fail("not_configured", "ADMIN_BOT_URL is not set");
  const method = call.method ?? "GET";
  const headers: Record<string, string> = { authorization: `Bearer ${bot.token}`, accept: "application/json" };
  if (call.body !== undefined) headers["content-type"] = "application/json";
  if (call.actor !== undefined) headers[ACTOR_HEADER] = actorHeader(call.actor);
  let answer: Response;
  try {
    answer = await fetcher(`${bot.url}/internal/admin${path}`, {
      method,
      headers,
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(method === "GET" ? READ_MS : WRITE_MS),
    });
  } catch (error) {
    return fail("unreachable", error instanceof Error ? error.name : "Error");
  }
  const status = answer.status;
  const json: unknown = status === 204 ? undefined : await answer.json().catch(() => undefined);
  if (REJECTIONS.has(status)) {
    const refusal = BotErrorSchema.safeParse(json);
    return fail("rejected", `HTTP ${status}`, {
      status,
      message: refusal.success ? refusal.data.message : null,
      field: refusal.success ? (refusal.data.field ?? null) : null,
    });
  }
  if (!answer.ok) return fail("refused", `HTTP ${status}`, { status });
  const parsed = schema.safeParse(json);
  if (!parsed.success) return fail("malformed", parsed.error.issues[0]?.path.join(".") || "body", { status });
  return { ok: true, data: parsed.data };
}
