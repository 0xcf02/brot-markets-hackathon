/**
 * Purpose: /admin/discord/texts, the Bot-Discord tab's Texts: behind the guard, the five texts the bot posted on
 *          Discord (welcome, rules, links, faq, beta), each editable in place with a link to the message.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { BotUnavailable } from "@/features/admin/discord/bot-unavailable";
import { loadTexts } from "@/features/admin/discord/load";
import { TextEditor } from "@/features/admin/discord/text-editor";

export default async function Page() {
  await requireAdminSession();
  const read = await loadTexts();
  if (!read.ok) return <BotUnavailable failure={read} what="Texts" />;
  return (
    <div className="space-y-5" data-testid="bot-texts">
      {read.data.texts.length === 0 ? <p className="m-0 text-sm text-muted">The bot has posted no texts yet.</p> : null}
      {read.data.texts.map((text) => (
        <TextEditor key={`${text.key}:${text.messageId ?? ""}`} text={text} />
      ))}
    </div>
  );
}
