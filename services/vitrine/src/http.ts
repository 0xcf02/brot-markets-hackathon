/**
 * Purpose: Vitrine's private HTTP API on loopback, in the shape of the bot's and Pretzel's:
 *          - `GET /healthz`, open: the service is up;
 *          - everything under `/internal/admin` needs the panel's bearer token and the signed-in partner, sent by the
 *            site's server as `X-Brot-Wallet` (the full address) and `X-Brot-Actor` (URL-encoded, "CTO · 4Evd…aWHn");
 *          - `GET /overview`; `POST /oven` (pause, resume, cap); `POST /leads/:id/stage`; `POST /croissant/:id`.
 *          No answer carries a lead's address or name: a lead is its code and its category. A refusal is
 *          `{ error, message, field? }` with its status; anything else is a 502 named by the error's class.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { timingSafeEqual } from "node:crypto";

import { changeOven, decideCroissant, type N8n, Refusal, setStage } from "./actions";
import { overview, type Sources } from "./read";

export type HttpDeps = { sources: Sources; n8n: N8n; token: string; read?: typeof overview };
export type Who = { wallet: string; actor: string };

const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
const refusal = (status: number, message: string, field?: string) =>
  json({ error: status === 404 ? "not_found" : "refused", message, ...(field ? { field } : {}) }, status);

export function tokenMatches(given: string | null, expected: string): boolean {
  const a = Buffer.from(given?.replace(/^Bearer /, "") ?? "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function whoOf(req: Request): Who | null {
  const wallet = req.headers.get("x-brot-wallet") ?? "";
  if (!WALLET.test(wallet)) return null;
  let actor = "";
  try {
    actor = decodeURIComponent(req.headers.get("x-brot-actor") ?? "")
      .trim()
      .slice(0, 80);
  } catch {
    actor = "";
  }
  return { wallet, actor: actor || `Team · ${wallet.slice(0, 4)}…${wallet.slice(-4)}` };
}

async function bodyOf(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 2_000) throw new Refusal(413, "The request is too large.");
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // falls through to the refusal
  }
  throw new Refusal(400, "The body must be a JSON object.");
}

async function route(req: Request, path: string, d: HttpDeps, who: Who): Promise<Response> {
  if (req.method === "GET" && path === "/overview") return json(await (d.read ?? overview)(d.sources));
  if (req.method !== "POST") return refusal(404, "No such route.");
  const db = d.sources.db;
  if (path === "/oven") return json(await changeOven(db, who.actor, await bodyOf(req)));
  const lead = path.match(/^\/leads\/([1-9]\d{0,9})\/stage$/);
  if (lead) return json(await setStage(db, who.actor, Number(lead[1]), await bodyOf(req)));
  const request = path.match(/^\/croissant\/([1-9]\d{0,9})$/);
  if (request) return json(await decideCroissant(db, d.n8n, who.actor, Number(request[1]), await bodyOf(req)));
  return refusal(404, "No such route.");
}

export async function handle(req: Request, d: HttpDeps): Promise<Response> {
  const url = new URL(req.url);
  if (url.pathname === "/healthz") return json({ ok: true });
  if (!url.pathname.startsWith("/internal/admin/")) return refusal(404, "No such route.");
  if (!tokenMatches(req.headers.get("authorization"), d.token)) return json({ error: "unauthorized" }, 401);
  const who = whoOf(req);
  if (!who) return refusal(400, "The panel did not say which partner is signed in.", "x-brot-wallet");
  try {
    return await route(req, url.pathname.slice("/internal/admin".length), d, who);
  } catch (error) {
    if (error instanceof Refusal) return refusal(error.status, error.message, error.field);
    const name = error instanceof Error ? error.name : "Error";
    console.warn(`vitrine: ${req.method} ${url.pathname} failed (${name})`);
    return json({ error: "failed", message: "Vitrine could not finish that: the database or n8n failed." }, 502);
  }
}
