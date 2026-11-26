/**
 * Purpose: the read API's routes, all GET (HEAD too) but the Crumbs ones and, when on, the keyed API's join preparation
 *          (POST): /api/v1/health, /api/v1/campaigns (filtered, paged),
 *          /api/v1/campaigns/:address, since Sprint 13 /api/v1/leaderboard (leaderboard.ts), and since Sprint 08's
 *          second part /api/v1/names and /api/v1/price. Every answer is JSON with CORS for the site; errors are
 *          {"error": {"code", "message"}}, never a stack trace. Reads only what is in memory: the chain snapshot, the
 *          program's history, the names and the last display price. Health's body is health.ts's: since Sprint 08's
 *          third part it adds `program_last_deploy_slot` and `entries_allowed`; every answer keeps its fields (TP §6:
 *          change only by adding), each shaped as its schema in @brot/sdk/schemas (read-api.ts). The indexer's read
 *          routes (activity, chance, recent activity, a wallet's entries, the ranking) go to it through
 *          indexer-proxy.ts, matched before the 404 (the founder's routing answer (a), 2026-10-13). Since Sprint 31 a
 *          campaign carries its v5 fields and the team label the indexer decided at its opening (team-labels.ts; while
 *          it lags, the config's team now). The only wallet route is Sprint 08's `/api/v1/wallets/:address/entries`,
 *          forwarded to the indexer: public chain data, its fields unchanged; no wallet's own v5 data (no Crumbs, no
 *          `usd_micros` sum) is added to it, only, since Sprint 49, two facts of each row's campaign (`cake`, `house_demo`),
 *          the indexer's, forwarded as it sends them. Since Sprint 34 a wallet's Crumbs reach its owner only through `POST /api/v1/crumbs/challenge`,
 *          `/balance` and `/redeem` (and their CORS preflight, `OPTIONS`), forwarded to the ledger by crumbs-proxy.ts
 *          with a salted key of the connection's address, never the address, a cookie or the browser's headers; the
 *          proxy keeps only that key, for its minute's limit, and nothing here logs a wallet, an address or a body.
 *          Since Sprint 38, the keyed API under `/api/v1/keyed` (keyed/routes.ts), matched first and only when given
 *          (API_KEYS_ENABLED=on); off, those paths fall through to the answers below, byte for byte an unknown path's.
 *          Since Sprint 43, a token's picture at `/api/v1/icons/:mint`, forwarded to the icon service (icons-proxy.ts).
 *          Since Sprint 49 a kind 19 campaign carries `cake`, what names its answers, and `house_demo` (cake-names.ts,
 *          campaign-of.ts, dto.ts): the indexer's, checked, and served only for the opening and the deadline that match.
 *          Since Sprint 51 the leaderboard reads each pot opening's indexer facts (`potOpenings`, pot-openings.ts).
 * Version: 0.9.3 (Sprint 51: `potOpenings`; 0.9.2, Sprint 49: `cake`, then `house_demo`; 0.9.1; 0.9.0, Sprint 43: the icons route; 0.8.0, Sprint 38: the keyed API, mounted when
 *          on; 0.7.1, the Crumbs CORS; 0.7.0, Sprint 34: the Crumbs routes, the peer's address; 0.6.0, Sprint 31: v5)
 * Sprint:  08 (indexer and API, hackathon MVP; the third part); 13; 23; 31; 34; 38; 43; 49; 51
 */
import { CRUMBS_ROUTE, crumbsFailure, crumbsPreflight, type CrumbsProxy } from "./crumbs-proxy";
import { healthBody } from "./health";
import { ICONS_ROUTE, type IconsProxy } from "./icons-proxy";
import type { Hidden } from "./hidden";
import type { History } from "./history";
import { isIndexerRoute, type IndexerProxy } from "./indexer-proxy";
import { isKeyedPath } from "./keyed/key";
import type { KeyedHandler } from "./keyed/routes";
import { createBoard, leaderboardOf, parseLeaderboardQuery } from "./leaderboard";
import type { Names } from "./names";
import type { PotOpenings } from "./pot-openings";
import { MAX_SERVED_SECONDS, priceBody, type Price } from "./price";
import { BadQuery, parseListQuery } from "./query";
import { campaignOf } from "./campaign-of";
import { toCampaign } from "./dto";
import type { Store } from "./store";
import type { TeamLabels } from "./team-labels";

/**
 * `history` is the program's own history for the leaderboard (without it the route answers 503); `hidden`, the wallets
 * left out of it at their owner's request.
 */
export type RouteOptions = {
  corsOrigin: string;
  cluster: string;
  history?: History;
  hidden?: Hidden;
  /** Sprint 08: the reviewed names and the listed feeds, and the display price; the server's clock for its age. */
  names?: Names;
  price?: Price;
  now?: () => bigint;
  /** K-11's switch (API_ENTRIES_ALLOWED): false turns `entries_allowed` off whatever the chain says; true if unset. */
  entriesSwitch?: boolean;
  /** The forwarding to the indexer (indexer-proxy.ts); without it, the indexer's routes answer 503. */
  indexer?: IndexerProxy;
  /** Sprint 31: the indexer's team label of each opening; without it, a campaign is labelled from its origin alone. */
  labels?: TeamLabels;
  /** Sprint 34: the forwarding of the Crumbs routes to the ledger; without it, they answer 503. */
  crumbs?: CrumbsProxy;
  /**
   * Sprint 38: the keyed API (keyed/routes.ts), given only while API_KEYS_ENABLED is `on`. Without it nothing matches
   * its paths, so each answers exactly as any unknown path does, whatever the method.
   */
  keyed?: KeyedHandler;
  /** Sprint 43: the forwarding to the icon service (icons-proxy.ts); without it, the icons route answers 503. */
  icons?: IconsProxy;
  /** Sprint 51: the indexer's two facts of each pot opening, for the leaderboard (pot-openings.ts); optional. */
  potOpenings?: PotOpenings;
};

const json = (body: unknown, status: number, cors: string) =>
  new Response(
    JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    {
      status,
      headers: { "content-type": "application/json", "access-control-allow-origin": cors, "cache-control": "no-store" },
    },
  );
const fail = (status: number, code: string, message: string, cors: string) =>
  json({ error: { code, message } }, status, cors);

export function createHandler(store: Store, options: RouteOptions) {
  const board = options.history ? createBoard(options.history, options.hidden, options.potOpenings) : null;
  const handle = route(store, options, board);
  // Any throw becomes the documented error shape, never a stack trace (the Sprint 08 security review, M2). `peer` is the
  // connection's address (Bun's `requestIP`), read by the Crumbs routes only.
  return async function safe(request: Request, peer: string | null = null): Promise<Response> {
    try {
      return await handle(request, peer);
    } catch {
      return fail(500, "internal", "the request could not be answered", options.corsOrigin);
    }
  };
}

function route(store: Store, options: RouteOptions, board: ReturnType<typeof createBoard> | null) {
  return async function handle(request: Request, peer: string | null): Promise<Response> {
    const cors = options.corsOrigin;
    const url = new URL(request.url);
    if (options.keyed && isKeyedPath(url.pathname)) return options.keyed(request, url, peer);
    const crumbs = url.pathname.match(CRUMBS_ROUTE);
    if (crumbs) {
      if (request.method === "OPTIONS") return crumbsPreflight(cors);
      if (request.method !== "POST") return crumbsFailure(405, "method_not_allowed", "POST only", cors);
      if (!options.crumbs)
        return crumbsFailure(503, "ledger_unavailable", "Crumbs cannot be read from here right now", cors);
      return options.crumbs(request, crumbs[1], peer, cors);
    }
    if (request.method !== "GET" && request.method !== "HEAD") return fail(405, "method_not_allowed", "GET only", cors);
    const snap = store.current();
    if (url.pathname === "/api/v1/health") return json(healthBody(store, options), snap ? 200 : 503, cors);
    if (url.pathname === "/api/v1/campaigns") {
      if (!snap) return fail(503, "starting", "the first chain read has not finished", cors);
      let query;
      try {
        query = parseListQuery(url);
      } catch (error) {
        if (error instanceof BadQuery) return fail(400, "bad_query", error.message, cors);
        throw error;
      }
      const matching = snap.rows.filter((row) => !query.states || query.states.has(toCampaign(row).state));
      const page = matching
        .slice(query.offset, query.offset + query.limit)
        .map((row) => campaignOf(snap, row, options.labels));
      return json(
        {
          as_of_slot: snap.asOfSlot,
          chain_time: snap.chain.unixTimestamp,
          total: matching.length,
          offset: query.offset,
          limit: query.limit,
          campaigns: page,
        },
        200,
        cors,
      );
    }
    if (url.pathname === "/api/v1/leaderboard") {
      const history = options.history;
      if (!snap || !history?.ready() || !board)
        return fail(503, "starting", "the program's history has not been read yet", cors);
      try {
        return json(leaderboardOf(history, snap, parseLeaderboardQuery(url), board(snap)), 200, cors);
      } catch (error) {
        if (error instanceof BadQuery) return fail(400, "bad_query", error.message, cors);
        throw error;
      }
    }
    // Sprint 08: two routes with no parameters; any query is a 400, as an unknown parameter is everywhere.
    if (url.pathname === "/api/v1/names" || url.pathname === "/api/v1/price") {
      if (url.search) return fail(400, "bad_query", "this route takes no parameters", cors);
      const chainTime = snap ? snap.chain.unixTimestamp : null;
      if (url.pathname === "/api/v1/names") {
        if (!options.names) return fail(503, "starting", "the names have not been read yet", cors);
        return json({ chain_time: chainTime, names: options.names.names(), feeds: options.names.feeds() }, 200, cors);
      }
      const price = options.price?.current();
      if (!price) return fail(503, "starting", "no price has been read yet", cors);
      const now = options.now ? options.now() : BigInt(Math.floor(Date.now() / 1_000));
      if (now - price.publishedAt > MAX_SERVED_SECONDS)
        return fail(503, "no_recent_price", "no price of the last day", cors);
      return json({ chain_time: chainTime, price: priceBody(price, now) }, 200, cors);
    }
    const detail = url.pathname.match(/^\/api\/v1\/campaigns\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (detail) {
      if (!snap) return fail(503, "starting", "the first chain read has not finished", cors);
      const row = snap.rows.find((r) => r.address.toString() === detail[1]);
      if (!row) return fail(404, "not_found", "no campaign at that address", cors);
      return json(
        {
          as_of_slot: snap.asOfSlot,
          chain_time: snap.chain.unixTimestamp,
          campaign: campaignOf(snap, row, options.labels),
        },
        200,
        cors,
      );
    }
    if (ICONS_ROUTE.test(url.pathname)) {
      if (!options.icons) return fail(503, "icons_unavailable", "icons are not served from here", cors);
      return options.icons(request, url, peer, cors);
    }
    if (isIndexerRoute(url.pathname)) {
      if (!options.indexer) return fail(503, "indexer_unavailable", "the indexer is not reachable from here", cors);
      return options.indexer(request, url, cors);
    }
    return fail(404, "not_found", "no such route", cors);
  };
}
