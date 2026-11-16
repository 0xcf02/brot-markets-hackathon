/**
 * Purpose: the shared win's picture (2026-11-16, the Victory Screen's link preview): `GET /c/<id>/win/<key>/<flags>.png`
 *          answers the win card as a PNG (1200 × 630), drawn on the server (features/victory/card-server.tsx) from the
 *          read API's record of that settlement (shared-win-api.ts), never from numbers in the address, with the
 *          baker's choices of what shows (`flags`, share-link.ts). The win must be this campaign's. A bad address or
 *          no such win is a 404; the API not answering is a 503; neither is kept by a cache. A drawn card never
 *          changes, so it is kept a day by browsers and a week at the edge. The US$ value is never drawn here: the
 *          server keeps no price of its own for the moment the baker shared.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import { CLUSTER } from "@/lib/config";
import { renderWinCard } from "@/features/victory/card-server";
import { closedQuestionOf } from "@/features/victory/closed-question";
import { closedWinCampaignOf, winView } from "@/features/victory/present";
import { readSharedWin } from "@/features/victory/shared-win-api";
import { isShareKey, readFlags } from "@/features/victory/share-link";
import { siteOf } from "@/features/victory/win-meta";

type Context = { params: Promise<{ id: string; key: string; flags: string }> };

const refuse = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request, context: Context): Promise<Response> {
  const { id, key, flags } = await context.params;
  const choice = flags.endsWith(".png") ? readFlags(flags.slice(0, -4)) : null;
  if (!/^\d{1,20}$/.test(id) || !isShareKey(key) || !choice) return refuse(404);
  let shared;
  try {
    shared = await readSharedWin(key);
  } catch {
    return refuse(503);
  }
  if (!shared || shared.item.id !== id) return refuse(404);
  const { host } = siteOf(request.headers);
  const question = closedQuestionOf(shared.item);
  const view = winView(
    closedWinCampaignOf(shared.item),
    shared.win,
    question,
    null,
    `${host}/c/${id}`,
    CLUSTER !== "mainnet-beta",
  );
  const card = renderWinCard(view.card, { ...choice.show, usd: false }, choice.theme);
  card.headers.set("cache-control", "public, max-age=86400, s-maxage=604800, immutable");
  return card;
}
