/**
 * Purpose: the panel's door to the board: every /admin/brioche/api/<path> request from the browser goes to
 *          brot-brioche (services/brioche/README.md) as the signed-in team wallet, with the site's token, only for the
 *          paths the board's API has. Refused, in this order: the panel off (503), a write from another origin (403),
 *          no team wallet signed in (401), the board not configured (503), a path the API does not have (404). The
 *          service's answers keep their status and body; the live stream is passed through as it comes, and stops when
 *          the page goes away. Errors use the service's shape `{ error, message }`, so the screens read one shape.
 *          From Q2 a file goes up as raw bytes (its name in X-File-Name, two minutes to arrive) and comes down with the
 *          service's own Content-Disposition, nosniff and sandbox, never cached by a shared cache.
 *          From Q3 the notices' paths (inbox, count, read, settings, switches, the Discord code, follows), the inbox's
 *          filter and page passed on as checked query parameters, nothing else of the query. From Q4 the search (its
 *          words, one board and the archived flag, checked) and "My cards".
 *          Pure of Next's request scope: the routes pass in the settings, the session and fetch.
 * Version: 0.4.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02; Q3, 2026-11-02; Q4, 2026-11-02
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
  `boards/${ID}/(lists|labels|events|archive)`,
  `lists/${ID}`,
  `lists/${ID}/(move|cards)`,
  `cards/${ID}`,
  `cards/${ID}/(move|activity|comments|checklists|links|template|cover|files)`,
  `labels/${ID}`,
  `comments/${ID}`,
  `checklists/${ID}`,
  `checklists/${ID}/items`,
  `items/${ID}`,
  `files/${ID}`,
  // Q3, the notices: each partner's own (the service refuses Pretzel's agent).
  "notices",
  "notices/(count|read)",
  `cards/${ID}/read`,
  "me/(settings|switches|discord|discord/code)",
  "follows",
  // Q4: the search and "My cards", over the caller's own boards.
  "search",
  "me/cards",
].map((p) => new RegExp(`^${p}$`));

export const knownPath = (path: string): boolean => PATHS.some((p) => p.test(path));

/** The query a path may carry to the service: the archived boards, and the inbox's filter and page. Nothing else. */
export function queryOf(path: string, url: string): string {
  const given = new URL(url).searchParams;
  if (path === "boards") return given.get("archived") === "1" ? "?archived=1" : "";
  if (path === "search") return searchQuery(given);
  if (path !== "notices") return "";
  const q = new URLSearchParams();
  if (given.get("unread") === "1") q.set("unread", "1");
  const kind = given.get("kind");
  if (kind && /^[a-z_]{1,24}$/.test(kind)) q.set("kind", kind);
  const before = given.get("before");
  if (before && /^\d{1,18}$/.test(before)) q.set("before", before);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** The search's own query: its words (1 to 100 characters), one board, and archived; nothing else. */
function searchQuery(given: URLSearchParams): string {
  const q = new URLSearchParams();
  const words = (given.get("q") ?? "").trim();
  if (words.length >= 1 && words.length <= 100) q.set("q", words);
  const board = given.get("board");
  if (board && new RegExp(`^${ID}$`).test(board)) q.set("board", board);
  if (given.get("archived") === "1") q.set("archived", "1");
  const s = q.toString();
  return s ? `?${s}` : "";
}

const READ_MS = 5_000;
const WRITE_MS = 10_000;
const UPLOAD_MS = 120_000;
/** What a file's download keeps from the service's answer. */
const FILE_HEADERS = ["content-disposition", "content-length", "x-content-type-options", "content-security-policy"];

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
  const uploading = request.method === "POST" && path.endsWith("/files");
  const download = !write && path.startsWith("files/");
  const query = queryOf(path, request.url);
  const headers: Record<string, string> = {
    authorization: `Bearer ${settings.brioche.token}`,
    "x-brot-actor": encodeURIComponent(session.wallet),
    accept: live ? "text/event-stream" : download ? "*/*" : "application/json",
  };
  if (uploading) {
    headers["content-type"] = "application/octet-stream";
    headers["x-file-name"] = request.headers.get("x-file-name") ?? "";
  } else if (write) headers["content-type"] = "application/json";
  const wait = uploading ? UPLOAD_MS : write ? WRITE_MS : READ_MS;
  const signal = live ? request.signal : AbortSignal.any([request.signal, AbortSignal.timeout(wait)]);
  let answer: Response;
  try {
    const body = uploading ? await request.arrayBuffer() : write ? await request.text() : undefined;
    answer = await (deps.fetcher ?? fetch)(`${settings.brioche.url}/internal/brioche/${path}${query}`, {
      method: request.method,
      headers,
      body,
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
  if (download && answer.ok) {
    out.set("cache-control", "private, max-age=300");
    for (const name of FILE_HEADERS) {
      const value = answer.headers.get(name);
      if (value) out.set(name, value);
    }
  }
  return new Response(answer.body, { status: answer.status, headers: out });
}
