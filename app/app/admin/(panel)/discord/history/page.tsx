/**
 * Purpose: /admin/discord/history, the Bot-Discord tab's History: behind the guard, the last 200 changes the bot
 *          recorded, from the panel and from Discord, newest first.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { BotUnavailable } from "@/features/admin/discord/bot-unavailable";
import { HistoryView } from "@/features/admin/discord/history";
import { loadAudit } from "@/features/admin/discord/load";

export default async function Page() {
  await requireAdminSession();
  const read = await loadAudit();
  return read.ok ? <HistoryView entries={read.data.entries} /> : <BotUnavailable failure={read} what="History" />;
}
