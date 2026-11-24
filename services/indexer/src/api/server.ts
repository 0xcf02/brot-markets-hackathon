/**
 * Purpose: serves the indexer's read routes (routes.ts) on its loopback port (TP §3.5; Sprint 08, slice 2), from the
 *          same SQLite handle the ingest writes: bun:sqlite answers each read between two refreshes, so a reader never
 *          sees a refresh half done. `/healthz` answers the server's own check with how fresh the file is and, since
 *          slice 3, what the process reports of itself (`health`: its last refresh, the wake-up, the feeds and the
 *          partners file, by error name only). Never a development error page or a stack trace. Since the admin
 *          panel, `/internal/…` goes to the team's private route (admin/routes.ts), off unless a token is set.
 *          Since Sprint 46's fix round, the indexer's build (`cluster`) reaches the private route's void classes.
 * Version: 0.3.1 (Sprint 46: the build; 0.3.0, the team's private route; 0.2.0, slice 3: the process's own health)
 * Sprint:  08 (indexer, API, relay and points), slices 2 and 3; the admin panel; 46
 */
import type { Cluster } from "@brot/sdk/read";

import { ADMIN_PREFIX, handleAdmin } from "../admin/routes";
import type { Store } from "../db/store";
import { freshness } from "./queries";
import { handle, type RouteOptions } from "./routes";

export function serveApi(
  store: Store,
  at: { hostname: string; port: number },
  options: RouteOptions & { health?: () => Record<string, unknown>; adminToken?: string | null; cluster?: Cluster },
) {
  return Bun.serve({
    hostname: at.hostname,
    port: at.port,
    development: false,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path.startsWith(ADMIN_PREFIX))
        return handleAdmin(store, request, options.adminToken ?? null, undefined, options.cluster);
      if (path === "/healthz")
        return Response.json(
          { status: "ok", ...freshness(store), ...options.health?.() },
          { headers: { "cache-control": "no-store" } },
        );
      return handle(store, request, options);
    },
    error: () =>
      Response.json({ error: { code: "internal", message: "The indexer could not answer" } }, { status: 500 }),
  });
}
