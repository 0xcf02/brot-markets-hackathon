/**
 * Purpose: the ledger service's routes on its loopback port (Sprint 31; 127.0.0.1:4203), GET only: `/healthz`, the
 *          server's own check (each domain file it keeps open, by its name and version, never a path; the price
 *          recorder's source, its last read and publish time and its last error by name), and the team's private price
 *          routes behind a token (`Authorization: Bearer`, compared in constant time; off when no token is set): the
 *          latest SOL/USD row, and the price valuation.ts gives a time (`/internal/v1/prices/at?t=<unix seconds>`). No
 *          route takes or answers a wallet. Errors are `{ error: { code, message } }`, never a stack trace.
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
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

export function createLedgerHandler(r: LedgerRoutes) {
  return function handle(request: Request): Response {
    try {
      if (request.method !== "GET") return fail(405, "method_not_allowed", "GET only");
      const url = new URL(request.url);
      if (url.pathname === "/healthz") return json({ status: "ok", domains: r.domains(), price: r.recorder() });
      if (!url.pathname.startsWith("/internal/v1/prices")) return fail(404, "not_found", "No such route");
      if (r.adminToken === null) return fail(404, "not_found", "No such route");
      if (!allowed(request, r.adminToken)) return fail(401, "unauthorized", "A team token is required");
      if (url.pathname === "/internal/v1/prices/latest") {
        const row = r.prices.db.query("SELECT * FROM sol_usd ORDER BY publish_time DESC LIMIT 1").get();
        return row ? json({ price: row }) : fail(404, "no_price", "No price recorded yet");
      }
      if (url.pathname === "/internal/v1/prices/at") {
        const t = url.searchParams.get("t") ?? "";
        if (!/^\d{1,12}$/.test(t) || [...url.searchParams.keys()].some((k) => k !== "t"))
          return fail(400, "bad_parameter", "t must be a time in Unix seconds, and the only parameter");
        const price = priceNear(r.prices, BigInt(t));
        return price
          ? json({ price })
          : fail(404, "no_price", "No price near that time: a person adds it, or it is held");
      }
      return fail(404, "not_found", "No such route");
    } catch {
      return fail(500, "internal", "The ledger could not answer");
    }
  };
}

export const serveLedger = (handle: (request: Request) => Response, at: { hostname: string; port: number }) =>
  Bun.serve({
    hostname: at.hostname,
    port: at.port,
    development: false,
    fetch: handle,
    error: () => fail(500, "internal", "The ledger could not answer"),
  });
