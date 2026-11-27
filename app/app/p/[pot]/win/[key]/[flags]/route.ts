/**
 * Purpose: the shared pot win's picture (Sprint 52, the twin of the campaign's `/c/<id>/win/<key>/<flags>.png`): `GET
 *          /p/<pot>/win/<key>/<flags>.png` answers the win card as a PNG (1200 x 630), drawn on the server
 *          (features/victory/card-server.tsx) from the read API's record of that settlement (shared-pot-win-api.ts), never from numbers in
 *          the address, with the baker's choices of what shows (`flags`, share-link.ts). The win must be this pot's, a split, and no house
 *          demonstration. A bad address or no such win is a 404; the API not answering is a 503; neither is kept by a cache. A drawn card
 *          never changes, so it is kept a day by browsers and a week at the edge. The address names the pot and the settlement, both public
 *          chain data, and no wallet; the US$ value is never drawn here.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { CLUSTER } from "@/lib/config";
import { renderWinCard } from "@/features/victory/card-server";
import { winView } from "@/features/victory/present";
import { potWinScreen } from "@/features/victory/pot-win-view";
import { readSharedPotWin } from "@/features/victory/shared-pot-win-api";
import { isShareKey, readFlags } from "@/features/victory/share-link";
import { siteOf } from "@/features/victory/win-meta";

type Context = { params: Promise<{ pot: string; key: string; flags: string }> };

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const refuse = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request, context: Context): Promise<Response> {
  const { pot, key, flags } = await context.params;
  const choice = flags.endsWith(".png") ? readFlags(flags.slice(0, -4)) : null;
  if (!BASE58.test(pot) || !isShareKey(key) || !choice) return refuse(404);
  let shared;
  try {
    shared = await readSharedPotWin(key);
  } catch {
    return refuse(503);
  }
  if (!shared || shared.pot.pot !== pot) return refuse(404);
  const { host } = siteOf(request.headers);
  const screen = potWinScreen(shared.win, shared.pot, []);
  const view = screen.refine(
    winView(screen.campaign, screen.win, screen.question, null, `${host}${screen.page}`, CLUSTER !== "mainnet-beta"),
  );
  const card = renderWinCard(view.card, { ...choice.show, usd: false }, choice.theme);
  card.headers.set("cache-control", "public, max-age=86400, s-maxage=604800, immutable");
  return card;
}
