/**
 * Purpose: the ledger service's routes on its loopback port (Sprint 31; 127.0.0.1:4203), GET only: /healthz, the
 *          server's own check (each domain file it keeps open, by its name and version, never a path; the price
 *          recorder's source, its last read, last new row and publish time and its last error by name; since the fix
 *          round `status: stale`, with HTTP 503, once the recorder has written no new row for 120 s), and the team's
 *          private price routes behind a token (`Authorization: Bearer`, compared in constant time; off when no token is
 *          set): the latest SOL/USD row, and the price valuation.ts gives a time
 *          (`/internal/v1/prices/at?t=<unix seconds>&max_age=<s>&conf_bps=<bps>`, the config's `entry_price_max_age`
 *          and `max_price_conf_bps`, which the caller reads from the config: the ledger holds no copy). These routes take
 *          and answer no wallet. Since Sprint 32, the Crumbs routes under `/v1/crumbs/` (POST, crumbs/routes.ts), when
 *          the service reads an indexer file: a balance answered only to its signed owner. Errors are
 *          `{ error: { code, message } }`, never a stack trace.
 *          Since Sprint 33, more routes mounted by prefix: the team panel's and a BD's own statement (panel/); since
 *          Sprint 38 the API keys' (keys/, with LEDGER_KEYS_ENABLED=on), listed first: the first prefix that matches wins.
 * Version: 0.3.1 (Sprint 38: the keys' mounts named; 0.3.0, Sprint 33: mounted routes; 0.2.0, the Crumbs routes)
 * Sprint:  31 (the ledger service); 32; 33; 38
 */
import { timingSafeEqual } from "node:crypto";

import type { RecorderState } from "./prices/recorder";
import { priceNear } from "./prices/valuation";
import type { Store } from "./store";

export type LedgerRoutes = {
  prices: Store;
  domains: () => readonly { domain: string; file: string; version: number }[];
  recorder: () => RecorderState | null;
  adminToken: string | null;
};

const json = (body: unknown, status = 200) =>
  new Response(
    JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    {
      status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    },
  );
const fail = (status: number, code: string, message: string) => json({ error: { code, message } }, status);

function allowed(request: Request, token: string | null): boolean {
  if (token === null) return false;
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const [a, b] = [Buffer.from(given), Buffer.from(token)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The `at` route's parameters, exactly these three, each a whole number in its range; null otherwise. */
function atParams(search: URLSearchParams) {
  const keys = [...search.keys()];
  if (keys.length !== 3 || !["t", "max_age", "conf_bps"].every((k) => keys.includes(k))) return null;
  const [t, age, bps] = ["t", "max_age", "conf_bps"].map((k) => search.get(k) ?? "");
  if (!/^\d{1,12}$/.test(t!) || !/^\d{1,3}$/.test(age!) || !/^\d{1,5}$/.test(bps!)) return null;
  if (Number(age) < 1 || Number(age) > 600 || Number(bps) > 10_000) return null;
  return { t: BigInt(t!), params: { maxAgeSeconds: BigInt(age!), maxConfBps: BigInt(bps!) } };
}

export function createLedgerHandler(r: LedgerRoutes) {
  return function handle(request: Request): Response {
    try {
      if (request.method !== "GET") return fail(405, "method_not_allowed", "GET only");
      const url = new URL(request.url);
      if (url.pathname === "/healthz") {
        const price = r.recorder();
        const status = price?.stale ? "stale" : "ok";
        return json({ status, domains: r.domains(), price }, status === "ok" ? 200 : 503);
      }
      if (!url.pathname.startsWith("/internal/v1/prices")) return fail(404, "not_found", "No such route");
      if (r.adminToken === null) return fail(404, "not_found", "No such route");
      if (!allowed(request, r.adminToken)) return fail(401, "unauthorized", "A team token is required");
      if (url.pathname === "/internal/v1/prices/latest") {
        const row = r.prices.db.query("SELECT * FROM sol_usd ORDER BY publish_time DESC LIMIT 1").get();
        return row ? json({ price: row }) : fail(404, "no_price", "No price recorded yet");
      }
      if (url.pathname === "/internal/v1/prices/at") {
        const at = atParams(url.searchParams);
        if (at === null)
          return fail(400, "bad_parameter", "t (Unix seconds), max_age (1-600 s) and conf_bps (0-10000), nothing else");
        const price = priceNear(r.prices, at.t, at.params);
        return price
          ? json({ price })
          : fail(404, "no_price", "No usable price near that time: a person adds it, or it is held");
      }
      return fail(404, "not_found", "No such route");
    } catch {
      return fail(500, "internal", "The ledger could not answer");
    }
  };
}

/** The Crumbs routes (crumbs/routes.ts), POST, under `/v1/crumbs/`; off when the service has no indexer file. */
export type CrumbsHandle = (request: Request, url: URL) => Promise<Response>;
/** Since Sprint 33: more routes by path prefix (the team panel's, panel/routes.ts; a BD's own, panel/bd-route.ts). */
export type Mounted = { prefix: string; handle: CrumbsHandle };

export const serveLedger = (
  handle: (request: Request) => Response,
  at: { hostname: string; port: number },
  crumbs: CrumbsHandle | null = null,
  more: readonly Mounted[] = [],
) =>
  Bun.serve({
    hostname: at.hostname,
    port: at.port,
    development: false,
    maxRequestBodySize: 8_192, // the Crumbs and panel routes take 4 KB at most; no route reads a larger body
    fetch: (request) => {
      const url = new URL(request.url);
      if (crumbs !== null && url.pathname.startsWith("/v1/crumbs/")) return crumbs(request, url);
      const mounted = more.find((m) => url.pathname.startsWith(m.prefix));
      return mounted ? mounted.handle(request, url) : handle(request);
    },
    error: () => fail(500, "internal", "The ledger could not answer"),
  });
