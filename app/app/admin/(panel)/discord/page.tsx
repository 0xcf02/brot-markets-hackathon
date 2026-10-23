/**
 * Purpose: /admin/discord, the Bot-Discord tab's Overview: behind the guard, the bot's state read on the server
 *          (features/admin/discord), or what to check when it cannot be read.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { BotUnavailable } from "@/features/admin/discord/bot-unavailable";
import { loadOverview } from "@/features/admin/discord/load";
import { BotOverview } from "@/features/admin/discord/overview";

export default async function Page() {
  await requireAdminSession();
  const read = await loadOverview();
  return read.ok ? <BotOverview overview={read.data} /> : <BotUnavailable failure={read} what="Overview" />;
}
