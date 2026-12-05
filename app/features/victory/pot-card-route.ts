/**
 * Purpose: the shared pot win's picture as a function of the request (Sprint 52, the twin of the campaign's `/c/<id>/win/<key>/<flags>.png`;
 *          the route file only calls it, so a test can inject the gate's config and the read API): `GET /p/<pot>/win/<key>/<flags>.png`
 *          answers the win card as a PNG (1200 x 630), drawn on the server (./card-server.tsx) from the read API's record of that
 *          settlement (./shared-pot-win-api.ts), never from numbers in the address, with the baker's choices of what shows (`flags`,
 *          ./share-link.ts). The win must be this pot's, a split, no house demonstration, and the pot's surface must be open (./pot-card-gate.ts:
 *          off devnet, before the config is read, with the format off or its source not public, nothing is drawn and the API is not asked).
 *          A bad address or no such win is a 404, and so is a site address that is not configured; the API not answering, or the config that
 *          could not be read, is a 503 (`ConfigUnreadable`); neither is kept by a cache. A drawn card never changes, so
 *          it is kept a day by browsers and a week at the edge. The address names the pot and the settlement, both public chain data, and no
 *          wallet; the US$ value is never drawn here; the address printed on it is the site's configured one (./pot-site.ts).
 *          Switching a pot format's bit OFF stops new cards at the origin only: the edge keeps a drawn card 604,800 s (browsers 86,400 s), so
 *          that switch is followed by a purge of every `/p/<pot>/win/...` path (Sprint 53, red team L9b; app/.env.example says so).
 * Version: 0.2.0 (Sprint 53 fix round: no card without SITE_ORIGIN, 503 for an unreadable config; 0.1.1 the purge noted; 0.1.0)
 * Sprint:  52 (lane qw, fix round); 53
 */
import { CLUSTER } from "@/lib/config";
import type { Show, Theme } from "./card-layout";
import { gatedPotWin, type CardGateDeps } from "./pot-card-gate";
import { potSiteOf } from "./pot-site";
import { potWinScreen } from "./pot-win-view";
import { winView, type WinView } from "./present";
import { isShareKey, readFlags } from "./share-link";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const refuse = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });

/** Draws a card as a Response: the route hands in `renderWinCard` (./card-server.tsx), a test a stub, so this file holds no JSX. */
export type DrawCard = (card: WinView["card"], show: Show, theme: Theme) => Response;

export async function potCardResponse(
  a: { pot: string; key: string; flags: string },
  deps: CardGateDeps,
  draw: DrawCard,
): Promise<Response> {
  const { pot, key, flags } = a;
  const choice = flags.endsWith(".png") ? readFlags(flags.slice(0, -4)) : null;
  if (!BASE58.test(pot) || !isShareKey(key) || !choice) return refuse(404);
  let shared;
  try {
    shared = await gatedPotWin(key, pot, deps);
  } catch {
    return refuse(503);
  }
  const site = potSiteOf();
  // No configured address, no card (Sprint 53, D21): a card that prints another host is worse than none.
  if (!shared || !site) return refuse(404);
  const { host } = site;
  const screen = potWinScreen(shared.win, shared.pot, []);
  const view = screen.refine(
    winView(screen.campaign, screen.win, screen.question, null, `${host}${screen.page}`, CLUSTER !== "mainnet-beta"),
  );
  const card = draw(view.card, { ...choice.show, usd: false }, choice.theme);
  card.headers.set("cache-control", "public, max-age=86400, s-maxage=604800, immutable");
  return card;
}
