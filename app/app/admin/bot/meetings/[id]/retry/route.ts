/**
 * Purpose: POST /admin/bot/meetings/<id>/retry: a failed meeting back in the transcription queue (the bot refuses any
 *          other status with 409). From the panel's own origin, for a signed-in team wallet
 *          (features/admin/discord/handlers.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { handleWrite } from "@/features/admin/discord/handlers";
import { ROUTE_DEPS } from "@/features/admin/discord/routes";
import { WRITES } from "@/features/admin/discord/writes";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handleWrite(request, WRITES.retry((await params).id), ROUTE_DEPS);
}
