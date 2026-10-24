/**
 * Purpose: the team's private route (the admin panel) on a hand-built file (admin-file.ts): the metrics only for the
 *          right bearer token, never cached and with no CORS header; off without a token; a wrong token, a query, a
 *          write or another path refused; the server routing /internal/ to it; the read API never forwarding it; and
 *          the token's settings (off when unset, from a credential file, refused when short and never quoted).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { AdminMetricsSchema } from "@brot/sdk/schemas";

import { isIndexerRoute } from "../../api/src/indexer-proxy";
import { ADMIN_METRICS_PATH, computeAdminMetrics, handleAdmin } from "../src/admin/routes";
import { serveApi } from "../src/api/server";
import { loadIndexerConfig } from "../src/config";
import { adminFile, NOW } from "./admin-file";

const { store, close } = adminFile();
afterAll(close);
const metrics = computeAdminMetrics(store, NOW);

describe("the team's private route", () => {
  const TOKEN = "t".repeat(40);
  const ask = (init: { path?: string; auth?: string; method?: string } = {}) =>
    handleAdmin(
      store,
      new Request(`http://127.0.0.1:4201${init.path ?? ADMIN_METRICS_PATH}`, {
        method: init.method ?? "GET",
        headers: init.auth === undefined ? {} : { authorization: init.auth },
      }),
      TOKEN,
      () => NOW,
    );

  test("the right token gets the metrics, never cached and with no CORS header", async () => {
    const answer = ask({ auth: `Bearer ${TOKEN}` });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(answer.headers.get("access-control-allow-origin")).toBeNull();
    expect(AdminMetricsSchema.parse(await answer.json())).toEqual(metrics);
  });

  test("no token, a wrong one, a query, a write or another path is refused", async () => {
    const code = async (r: Response) => [r.status, ((await r.json()) as { error: { code: string } }).error.code];
    expect(await code(ask())).toEqual([401, "unauthorized"]);
    expect(await code(ask({ auth: `Bearer ${TOKEN}x` }))).toEqual([401, "unauthorized"]);
    expect(await code(ask({ auth: TOKEN }))).toEqual([401, "unauthorized"]);
    expect(await code(ask({ auth: `Bearer ${TOKEN}`, path: `${ADMIN_METRICS_PATH}?x=1` }))).toEqual([
      400,
      "unknown_parameter",
    ]);
    expect(await code(ask({ auth: `Bearer ${TOKEN}`, method: "POST" }))).toEqual([405, "method_not_allowed"]);
    expect(await code(ask({ auth: `Bearer ${TOKEN}`, path: "/internal/v1/admin/other" }))).toEqual([404, "not_found"]);
    const off = handleAdmin(store, new Request(`http://x${ADMIN_METRICS_PATH}`, { headers: {} }), null);
    expect(await code(off)).toEqual([404, "not_found"]);
  });

  test("the server routes /internal/ to it; the read API never forwards it", async () => {
    const server = serveApi(store, { hostname: "127.0.0.1", port: 0 }, { corsOrigin: "*", adminToken: TOKEN });
    try {
      const at = `http://127.0.0.1:${server.port}${ADMIN_METRICS_PATH}`;
      expect((await fetch(at)).status).toBe(401);
      expect((await fetch(at, { headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(200);
    } finally {
      server.stop(true);
    }
    expect(isIndexerRoute(ADMIN_METRICS_PATH)).toBe(false);
    expect(isIndexerRoute(`/api/v1${ADMIN_METRICS_PATH}`)).toBe(false);
  });

  test("the token: off when unset, from a credential file, refused when short", () => {
    const BASE = { INDEXER_RPC_URL: "https://api.devnet.solana.com", INDEXER_DB_PATH: "/tmp/x.sqlite" };
    expect(loadIndexerConfig(BASE).adminToken).toBeNull();
    expect(loadIndexerConfig({ ...BASE, INDEXER_ADMIN_TOKEN_FILE: "/cred/t" }, () => `${TOKEN}\n`).adminToken).toBe(
      TOKEN,
    );
    expect(() => loadIndexerConfig({ ...BASE, INDEXER_ADMIN_TOKEN: "short" })).toThrow("at least 32");
    expect(() => loadIndexerConfig({ ...BASE, INDEXER_ADMIN_TOKEN: "short" })).not.toThrow("short");
  });
});
