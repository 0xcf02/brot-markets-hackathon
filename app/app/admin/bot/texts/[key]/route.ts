/**
 * Purpose: PUT /admin/bot/texts/<key> `{ title, body }`: one of the five texts the bot posted (welcome, rules, links,
 *          faq, beta), edited in place on Discord. From the panel's own origin, for a signed-in team wallet
 *          (features/admin/discord/handlers.ts); another key is a 404.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { handleWrite } from "@/features/admin/discord/handlers";
import { ROUTE_DEPS } from "@/features/admin/discord/routes";
import { WRITES } from "@/features/admin/discord/writes";

type Context = { params: Promise<{ key: string }> };

export async function PUT(request: Request, { params }: Context) {
  return handleWrite(request, WRITES.text((await params).key), ROUTE_DEPS);
}
