/**
 * Purpose: the panel's door to the board: every /admin/brioche/api/<path> request from the browser goes to
 *          brot-brioche (services/brioche/README.md) as the signed-in team wallet, with the site's token, only for the
 *          paths the board's API has. Refused, in this order: the panel off (503), a write from another origin (403),
 *          no team wallet signed in (401), the board not configured (503), a path the API does not have (404). The
 *          service's answers keep their status and body; the live stream is passed through as it comes, and stops when
 *          the page goes away. Errors use the service's shape `{ error, message }`, so the screens read one shape.
 *          Pure of Next's request scope: the routes pass in the settings, the session and fetch.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import type { AdminSession } from "../access/session";
import { fromOwnOrigin } from "../access/session";
import type { AdminSettings } from "../access/settings";
import { BRIOCHE } from "./copy";

export type RelayDeps = {
  settings: () => AdminSettings | null;
  session: () => Promise<AdminSession | null>;
  fetcher?: typeof fetch;
};

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** The board API's paths (the service checks the method again). */
const PATHS = [
  "members",
  "boards",
  `boards/${ID}`,
  `boards/${ID}/(lists|labels|events)`,
  `lists/${ID}`,
  `lists/${ID}/(move|cards)`,
  `cards/${ID}`,
  `cards/${ID}/move`,
  `labels/${ID}`,
].map((p) => new RegExp(`^${p}$`));

export const knownPath = (path: string): boolean => PATHS.some((p) => p.test(path));

const READ_MS = 5_000;
const WRITE_MS = 10_000;

const refuse = (status: number, error: string, message: string) =>
  Response.json({ error, message }, { status, headers: { "cache-control": "no-store" } });

export async function relay(request: Request, segments: string[], deps: RelayDeps): Promise<Response> {
  const settings = deps.settings();
  const write = request.method !== "GET";
  if (!settings) return refuse(503, "admin_off", BRIOCHE.refusals.admin_off);
  if (write && !fromOwnOrigin(request, settings)) return refuse(403, "cross_origin", BRIOCHE.refusals.cross_origin);
  const session = await deps.session();
  if (!session) return refuse(401, "signed_out", BRIOCHE.refusals.signed_out);
  if (!settings.brioche) return refuse(503, "brioche_off", BRIOCHE.refusals.brioche_off);
  const path = segments.join("/");
  if (!knownPath(path)) return refuse(404, "not_found", BRIOCHE.refusals.not_found);
  const live = path.endsWith("/events");
  const query = path === "boards" && new URL(request.url).searchParams.get("archived") === "1" ? "?archived=1" : "";
  const headers: Record<string, string> = {
    authorization: `Bearer ${settings.brioche.token}`,
    "x-brot-actor": encodeURIComponent(session.wallet),
    accept: live ? "text/event-stream" : "application/json",
  };
  if (write) headers["content-type"] = "application/json";
  const signal = live ? request.signal : AbortSignal.any([request.signal, AbortSignal.timeout(write ? WRITE_MS : READ_MS)]);
  let answer: Response;
  try {
    answer = await (deps.fetcher ?? fetch)(`${settings.brioche.url}/internal/brioche/${path}${query}`, {
      method: request.method,
      headers,
      body: write ? await request.text() : undefined,
      cache: "no-store",
      redirect: "error",
      signal,
    });
  } catch (error) {
    console.warn(`admin: brot-brioche did not answer (${error instanceof Error ? error.name : "Error"})`);
    return refuse(502, "brioche_unreachable", BRIOCHE.refusals.unreachable);
  }
  if (answer.status === 401) return refuse(502, "brioche_refused", BRIOCHE.refusals.refused);
  const type = answer.headers.get("content-type") ?? "application/json";
  const out = new Headers({ "content-type": type, "cache-control": "no-store, no-transform" });
  if (live) out.set("x-accel-buffering", "no");
  return new Response(answer.body, { status: answer.status, headers: out });
}
