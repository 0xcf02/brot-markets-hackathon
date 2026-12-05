/**
 * Purpose: the indexer's read routes (TP §6; Sprint 08, slice 2), all GET (HEAD too): a campaign's activity and the
 *          history of its split (`/api/v1/campaigns/:address/activity` and `/chance`, the latest opening unless
 *          `?opening=` names one), the recent entries across campaigns (`/api/v1/activity?limit=`), a wallet's
 *          entries (`/api/v1/wallets/:address/entries`), and since slice 3 the home page's order
 *          (`/api/v1/ranking?listed=&limit=&offset=`). The three lists that grew without bound are paged:
 *          `?limit=` (100 by default, 1 to 500) and `?before=` (the `next_before` of the page after), with the cursor
 *          of campaign-pages.ts and wallet-pages.ts. Every answer carries `as_of_slot` and `chain_time`; an unknown
 *          query parameter, a bad address, number or cursor is a 400, an unknown campaign or opening a 404, any throw
 *          a JSON 500; errors are `{ error: { code, message } }`, never a stack trace. Cached a few seconds at the edge.
 *          Since 2026-11-12, the closed campaigns (`/api/v1/closed-campaigns?campaign=&opening=&limit=&offset=`,
 *          closed.ts), which the read API forwards. Since Sprint 31, the openings' labels for the read API (`/api/v1/openings?closed=&limit=&offset=`,
 *          openings.ts), which the read API does not forward. Since Sprint 37, a campaign's activity names its
 *          currency, and the USDC answers (escrows.ts): an opening's token payouts, a wallet's escrows and every escrow
 *          still owed (`/api/v1/escrows`, the keeper's; the read API forwards the first two only), paged by offset.
 *          Since 2026-11-13, a price account's recorded updates (`/api/v1/feeds/:account/history?range=`, feed-history.ts).
 *          Since 2026-11-16, one shared win (`/api/v1/wins/:key`, shared-win.ts), for the Victory Screen's link preview.
 *          Since Sprint 47, a kind 19 opening's Cake (`/api/v1/campaigns/:address/cake?opening=`, cake.ts). Since Sprint
 *          50, a pot's four routes (pot-routes.ts).
 * Version: 0.10.0 (Sprint 50: the pot; 0.9.0, Sprint 47: the Cake; 0.8.0, 2026-11-16: the shared win; 0.7.0: the feed history; 0.6.0: the closed campaigns; 0.5.0, Sprint 37: USDC; 0.4.0, Sprint 31; 0.3.0)
 * Sprint:  08 (indexer, API, relay and points), slices 2 and 3; 31; 37 (lane s37a); outside the roadmap; 47 (lane qs); 50
 */
import type { Store } from "../db/store";
import { cakeAnswer } from "./cake";
import { campaignActivityPage, campaignChancePage } from "./campaign-pages";
import { CLOSED_PARAMS, closedAnswer } from "./closed";
import { campaignPayouts, currencyOf, owedEscrows, walletEscrows } from "./escrows";
import { DEFAULT_RANGE, feedHistory, isRange } from "./feed-history";
import type { Unreadable } from "./cake-names";
import { OPENINGS_DEFAULT, OPENINGS_MAX, openingsPage } from "./openings";
import { potRoute } from "./pot-routes";
import { freshness, latestOpening, recentEntries } from "./queries";
import { rankingPage } from "./ranking";
import { addressOf, params, Refusal, whole } from "./refusal";
import { sharedWinAnswer } from "./shared-win";
import { parseCursor, walletEntriesPage } from "./wallet-pages";

export type RouteOptions = {
  corsOrigin: string;
  /** Told of a kind 19 opening whose stored Cake event does not decode (its item says null; the page answers). */
  onCakeUnreadable?: (u: Unreadable) => void;
};

/** The recent entries' page size: 20 unless `?limit=` asks for 1 to 100. */
const RECENT_DEFAULT = 20;
const RECENT_MAX = 100;
/** The ranking's page size: 50 unless `?limit=` asks for 1 to 100, as the campaign list's. */
const RANKING_DEFAULT = 50;
/**
 * The paged lists' page size: 100 unless `?limit=` asks for 1 to 500. The largest page, 500 wallet rows of kind 19
 * Cakes of ten price subjects at their widest, is about 0.8 MB: under the read API's 1,048,576-byte cap, with a fifth
 * to spare (tests/cake-wallet-size.test.ts); a new per-row field must keep that test passing or lower this.
 */
const PAGE_DEFAULT = 100;
const PAGE_MAX = 500;

const json = (body: unknown, status: number, o: RouteOptions, cache: boolean) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "access-control-allow-origin": o.corsOrigin,
      "cache-control": cache ? "public, max-age=0, s-maxage=5" : "no-store",
    },
  });

/** A campaign list's cursor: the `seq` of an event of the opening, or nothing. */
const seqOf = (text: string | undefined): number | null => {
  if (text === undefined) return null;
  if (!/^\d{1,15}$/.test(text)) throw new Refusal(400, "bad_parameter", "before must be a next_before this route gave");
  return Number(text);
};

/** The opening asked for, or the latest; a 404 when the address never had a campaign or not that opening. */
function openingOf(store: Store, address: string, asked: number | undefined): number {
  const latest = latestOpening(store, address);
  if (latest === null) throw new Refusal(404, "not_found", "No campaign was opened at this address");
  if (asked !== undefined && asked > latest) throw new Refusal(404, "not_found", "No such opening at this address");
  return asked ?? latest;
}

/** An offset page: `?limit=` 1 to 500 (100 by default) and `?offset=`. */
const paging = (q: Map<string, string>) => ({
  limit: whole(q.get("limit"), "limit", 1, PAGE_MAX) ?? PAGE_DEFAULT,
  offset: whole(q.get("offset"), "offset", 0, 100_000_000) ?? 0,
});

function route(store: Store, url: URL, options: RouteOptions): unknown {
  const told = options.onCakeUnreadable;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] !== "api" || parts[1] !== "v1") throw new Refusal(404, "not_found", "No such route");
  const [, , head, id, tail] = parts;
  if (head === "campaigns" && id && (tail === "activity" || tail === "chance") && parts.length === 5) {
    const q = params(url, ["opening", "limit", "before"]);
    const campaign = addressOf(id);
    const page = { limit: whole(q.get("limit"), "limit", 1, PAGE_MAX) ?? PAGE_DEFAULT, before: seqOf(q.get("before")) };
    const opening = openingOf(store, campaign, whole(q.get("opening"), "opening", 1, 1_000_000));
    if (tail === "activity") {
      const { items, next_before } = campaignActivityPage(store, campaign, opening, page);
      return {
        ...freshness(store),
        campaign,
        opening,
        currency: currencyOf(store, campaign, opening),
        items,
        next_before,
      };
    }
    const { points, next_before } = campaignChancePage(store, campaign, opening, page);
    return { ...freshness(store), campaign, opening, points, next_before };
  }
  // Sprint 47: a kind 19 opening's Cake (cake.ts), from its stored events.
  if (head === "campaigns" && id && tail === "cake" && parts.length === 5) {
    const q = params(url, ["opening"]);
    const campaign = addressOf(id);
    return cakeAnswer(store, campaign, openingOf(store, campaign, whole(q.get("opening"), "opening", 1, 1_000_000)));
  }
  // Sprint 37: the USDC answers (escrows.ts); the campaign's amounts are units of its currency.
  if (head === "campaigns" && id && tail === "payouts" && parts.length === 5) {
    const q = params(url, ["opening", "limit", "offset"]);
    const campaign = addressOf(id);
    const opening = openingOf(store, campaign, whole(q.get("opening"), "opening", 1, 1_000_000));
    const items = campaignPayouts(store, campaign, opening, paging(q));
    return { ...freshness(store), campaign, opening, currency: currencyOf(store, campaign, opening), items };
  }
  if (
    (head === "escrows" && parts.length === 3) ||
    (head === "wallets" && id && tail === "escrows" && parts.length === 5)
  ) {
    const q = params(url, ["limit", "offset"]);
    if (head === "escrows") return { ...freshness(store), items: owedEscrows(store, paging(q)) };
    const wallet = addressOf(id!);
    return { ...freshness(store), wallet, items: walletEscrows(store, wallet, paging(q)) };
  }
  if (head === "feeds" && id && tail === "history" && parts.length === 5) {
    const range = params(url, ["range"]).get("range") ?? DEFAULT_RANGE;
    if (!isRange(range)) throw new Refusal(400, "bad_parameter", "range must be 24h, 7d or 30d");
    const fresh = freshness(store);
    const now = fresh.chain_time === null ? null : Number(fresh.chain_time);
    return { ...fresh, ...feedHistory(store, addressOf(id), range, now) };
  }
  if (head === "activity" && parts.length === 3) {
    const q = params(url, ["limit"]);
    const limit = whole(q.get("limit"), "limit", 1, RECENT_MAX) ?? RECENT_DEFAULT;
    return { ...freshness(store), items: recentEntries(store, limit) };
  }
  if (head === "ranking" && parts.length === 3) {
    const q = params(url, ["listed", "limit", "offset"]);
    const flag = q.get("listed");
    if (flag !== undefined && flag !== "true" && flag !== "false")
      throw new Refusal(400, "bad_parameter", "listed must be true or false");
    const limit = whole(q.get("limit"), "limit", 1, RECENT_MAX) ?? RANKING_DEFAULT;
    const offset = whole(q.get("offset"), "offset", 0, 100_000_000) ?? 0;
    const page = rankingPage(store, { listed: flag === undefined ? null : flag === "true", limit, offset });
    return { ...freshness(store), total: page.total, offset, limit, items: page.items };
  }
  if (head === "openings" && parts.length === 3) {
    const q = params(url, ["closed", "limit", "offset"]);
    const flag = q.get("closed");
    if (flag !== undefined && flag !== "true" && flag !== "false")
      throw new Refusal(400, "bad_parameter", "closed must be true or false");
    const limit = whole(q.get("limit"), "limit", 1, OPENINGS_MAX) ?? OPENINGS_DEFAULT;
    const offset = whole(q.get("offset"), "offset", 0, 100_000_000) ?? 0;
    const page = openingsPage(store, { closed: flag === undefined ? null : flag === "true", limit, offset }, told);
    return { ...freshness(store), total: page.total, offset, limit, items: page.items };
  }
  if (head === "closed-campaigns" && parts.length === 3) return closedAnswer(store, params(url, CLOSED_PARAMS), told);
  if (head === "wins" && id && parts.length === 4) {
    params(url, []);
    return sharedWinAnswer(store, id, told);
  }
  if (head === "wallets" && id && tail === "entries" && parts.length === 5) {
    const q = params(url, ["limit", "before"]);
    const wallet = addressOf(id);
    const text = q.get("before");
    const before = text === undefined ? null : parseCursor(text);
    if (text !== undefined && before === null)
      throw new Refusal(400, "bad_parameter", "before must be a next_before this route gave");
    const limit = whole(q.get("limit"), "limit", 1, PAGE_MAX) ?? PAGE_DEFAULT;
    const { items, next_before } = walletEntriesPage(store, wallet, { limit, before }, told);
    return { ...freshness(store), wallet, items, next_before };
  }
  const pot = potRoute(store, parts, url); // Sprint 50: a pot's routes (pot-routes.ts)
  if (pot !== undefined) return pot;
  throw new Refusal(404, "not_found", "No such route");
}

/** One request in, one JSON answer out; never throws. */
export function handle(store: Store, request: Request, options: RouteOptions): Response {
  if (request.method !== "GET" && request.method !== "HEAD")
    return json({ error: { code: "method_not_allowed", message: "Read-only: GET or HEAD" } }, 405, options, false);
  try {
    return json(route(store, new URL(request.url), options), 200, options, true);
  } catch (caught) {
    if (caught instanceof Refusal)
      return json({ error: { code: caught.code, message: caught.message } }, caught.status, options, false);
    return json({ error: { code: "internal", message: "The indexer could not answer" } }, 500, options, false);
  }
}
