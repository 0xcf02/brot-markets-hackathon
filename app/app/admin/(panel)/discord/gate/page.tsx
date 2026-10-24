/**
 * Purpose: /admin/discord/gate, the Bot-Discord tab's Gate: behind the guard, the gate's settings (minimum account age,
 *          the raid's joins and window, the automatic lockdown) and the tickets' hourly limit, each form bounded by the
 *          limits the bot sends.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { BotUnavailable } from "@/features/admin/discord/bot-unavailable";
import { loadSettings } from "@/features/admin/discord/load";
import { GATE_FIELDS, TICKET_FIELDS } from "@/features/admin/discord/settings-fields";
import { SettingsForm } from "@/features/admin/discord/settings-form";
import { SettingsNote } from "@/features/admin/discord/settings-note";

export default async function Page() {
  await requireAdminSession();
  const read = await loadSettings();
  if (!read.ok) return <BotUnavailable failure={read} what="Gate" />;
  const { settings, limits, updatedAt, updatedBy } = read.data;
  return (
    <div className="space-y-5" data-testid="bot-gate">
      <SettingsForm
        group="gate"
        title="Gate"
        hint="who gets in"
        fields={GATE_FIELDS}
        values={settings.gate}
        limits={limits}
      />
      <SettingsForm group="tickets" title="Tickets" fields={TICKET_FIELDS} values={settings.tickets} limits={limits} />
      <SettingsNote at={updatedAt} by={updatedBy} />
    </div>
  );
}
