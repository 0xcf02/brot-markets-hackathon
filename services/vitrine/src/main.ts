/**
 * Purpose: starts brot-vitrine on 127.0.0.1 (only the site's server, on this host, calls it): reads its settings,
 *          refusing to start on a bad one (config.ts), opens the captação database and, when set, Umami's, and serves
 *          the private API (http.ts). Logs one JSON line per event, with error names only, never a URL or a token.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 *
 * Run: VITRINE_DATABASE_URL_FILE=… VITRINE_TOKEN_FILE=… bun services/vitrine/src/main.ts
 */
import { parseConfig } from "./config";
import { handle } from "./http";
import { connect } from "./read";

const cfg = parseConfig(process.env);
if ("off" in cfg) {
  console.error(JSON.stringify({ event: "not-started", why: cfg.off }));
  process.exit(1);
}
const db = connect(cfg.databaseUrl);
const umami = cfg.umami ? { db: connect(cfg.umami.url), website: cfg.umami.website } : null;
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: cfg.port,
  fetch: (req) => handle(req, { sources: { db, umami }, n8n: cfg.n8n, token: cfg.token }),
});
console.log(
  JSON.stringify({
    event: "start",
    api: `127.0.0.1:${server.port}`,
    umami: Boolean(umami),
    croissant: Boolean(cfg.n8n),
  }),
);

process.on("SIGTERM", async () => {
  server.stop();
  await Promise.allSettled([db.close(), umami?.db.close()]);
  process.exit(0);
});
