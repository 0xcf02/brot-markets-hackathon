/**
 * Purpose: the shared pot win's picture (Sprint 52, the twin of the campaign's `/c/<id>/win/<key>/<flags>.png`): `GET
 *          /p/<pot>/win/<key>/<flags>.png`. The whole of it, the gate included, is features/victory/pot-card-route.ts, so a test can
 *          drive it; this file only hands it the request's address.
 * Version: 0.2.0 (Sprint 52's fix round: the gate and the configured host; 0.1.0)
 * Sprint:  52 (lane qw)
 */
import { renderWinCard } from "@/features/victory/card-server";
import { potCardResponse } from "@/features/victory/pot-card-route";

type Context = { params: Promise<{ pot: string; key: string; flags: string }> };

export async function GET(_request: Request, context: Context): Promise<Response> {
  return potCardResponse(await context.params, {}, renderWinCard);
}
