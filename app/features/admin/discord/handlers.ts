/**
 * Purpose: how the panel's routes under /admin/bot/ answer the browser, before and after the bot. A write (POST, PUT,
 *          DELETE) is refused, in this order, when the panel is off (503), the request comes from another origin than
 *          ADMIN_ORIGIN (403), no team wallet is signed in (401), the bot is not configured (503), the path names
 *          nothing (404) or the body does not match its schema (400, with the field); only then is it sent to the bot,
 *          as the signed-in wallet's actor (actor.ts). The member search (GET) needs the session only. The bot's
 *          refusals keep their status and their sentence; an unreachable, refusing or malformed bot is a 502 in words.
 *          The answer is JSON, never cached; errors are `{ error: { code, message, field? } }` like the sign-in's.
 *          Pure of Next's request scope: the routes pass in the settings, the session and fetch (routes.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { NextResponse } from "next/server";
import type { z } from "zod";

import { jsonBody, reply } from "../access/respond";
import { fromOwnOrigin, type AdminSession } from "../access/session";
import type { AdminSettings } from "../access/settings";
import { actorOf } from "./actor";
import { callBot, type BotFailure } from "./client";
import { BOT_STATUS, REFUSALS } from "./copy";
import { MembersSchema } from "./schemas";

export type RouteDeps = {
  settings: () => AdminSettings | null;
  session: () => Promise<AdminSession | null>;
  roleOf: (wallet: string) => string | null;
  fetcher?: typeof fetch;
};

export type WriteSpec<T> = {
  method: "POST" | "PUT" | "DELETE";
  /** The bot's path; null when the route's own path names nothing (an unknown text key, a malformed id). */
  path: `/${string}` | null;
  /** The body's schema; null for a write without one (retry, delete). */
  body: z.ZodType | null;
  answer: z.ZodType<T>;
  /** The write creates something: the browser gets 201, as the bot answers. */
  creates?: boolean;
};

type Code = keyof typeof REFUSALS | "bot_rejected";

const refuse = (status: number, code: Code, message: string, field?: string | null) =>
  reply({ error: { code, message, ...(field ? { field } : {}) } }, status);

/** The bot's failure, for the browser: its own status and sentence for a rejection, 502 otherwise. */
export function fromBot(failure: BotFailure): NextResponse {
  if (failure.reason === "rejected" && failure.status !== null) {
    const message = failure.message ?? BOT_STATUS[failure.status] ?? REFUSALS.invalid;
    return refuse(failure.status, "bot_rejected", message, failure.field);
  }
  if (failure.reason === "not_configured") return refuse(503, "bot_off", REFUSALS.bot_off);
  const code = `bot_${failure.reason}` as "bot_unreachable" | "bot_refused" | "bot_malformed";
  console.warn(`admin: the Discord bot's admin API failed (${failure.reason}, ${failure.detail})`);
  return refuse(502, code, REFUSALS[code]);
}

/** The settings and the signed-in session, or the refusal that comes first. */
async function admit(request: Request, deps: RouteDeps, write: boolean) {
  const settings = deps.settings();
  if (!settings) return refuse(503, "admin_off", REFUSALS.admin_off);
  if (write && !fromOwnOrigin(request, settings)) return refuse(403, "cross_origin", REFUSALS.cross_origin);
  const session = await deps.session();
  if (!session) return refuse(401, "signed_out", REFUSALS.signed_out);
  if (!settings.bot) return refuse(503, "bot_off", REFUSALS.bot_off);
  return { bot: settings.bot, session };
}

export async function handleWrite<T>(request: Request, spec: WriteSpec<T>, deps: RouteDeps): Promise<NextResponse> {
  const admitted = await admit(request, deps, true);
  if (admitted instanceof NextResponse) return admitted;
  if (!spec.path) return refuse(404, "not_found", REFUSALS.not_found);
  let body: unknown;
  if (spec.body) {
    const parsed = spec.body.safeParse(await jsonBody(request));
    if (!parsed.success) return refuse(400, "invalid", REFUSALS.invalid, parsed.error.issues[0]?.path.join("."));
    body = parsed.data;
  }
  const { bot, session } = admitted;
  const actor = actorOf(session.wallet, deps.roleOf(session.wallet));
  const result = await callBot(bot, spec.path, spec.answer, { method: spec.method, body, actor }, deps.fetcher);
  if (!result.ok) return fromBot(result);
  if (spec.method === "DELETE")
    return new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  return reply(result.data, spec.creates ? 201 : 200);
}

/** GET /admin/bot/members?q=: the bot's member search (at most 25), for the "who" pickers. */
export async function handleMembers(request: Request, deps: RouteDeps): Promise<NextResponse> {
  const admitted = await admit(request, deps, false);
  if (admitted instanceof NextResponse) return admitted;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 50);
  if (q.length < 2) return reply({ members: [] });
  const path = `/members?q=${encodeURIComponent(q)}` as const;
  const result = await callBot(admitted.bot, path, MembersSchema, {}, deps.fetcher);
  return result.ok ? reply(result.data) : fromBot(result);
}
