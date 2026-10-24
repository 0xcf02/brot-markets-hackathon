/**
 * Purpose: /admin/discord/meetings, the Bot-Discord tab's Meetings: behind the guard, the meetings the bot recorded
 *          (newest first, each linked to its page) and the recorder's settings (language, model, summary, where it
 *          goes, when it stops, how long the audio is kept). The two reads run together.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { BotUnavailable } from "@/features/admin/discord/bot-unavailable";
import { loadMeetings, loadSettings } from "@/features/admin/discord/load";
import { MeetingsList } from "@/features/admin/discord/meetings";
import { MEET_FIELDS } from "@/features/admin/discord/settings-fields";
import { SettingsForm } from "@/features/admin/discord/settings-form";
import { SettingsNote } from "@/features/admin/discord/settings-note";

export default async function Page() {
  await requireAdminSession();
  const [meetings, settings] = await Promise.all([loadMeetings(), loadSettings()]);
  return (
    <div className="space-y-5" data-testid="bot-meetings-page">
      {meetings.ok ? (
        <MeetingsList meetings={meetings.data.meetings} />
      ) : (
        <BotUnavailable failure={meetings} what="Meetings" />
      )}
      {settings.ok ? (
        <>
          <SettingsForm
            group="meet"
            title="Recorder"
            hint="applies to the next meeting"
            fields={MEET_FIELDS}
            values={settings.data.settings.meet}
            limits={settings.data.limits}
          />
          <SettingsNote at={settings.data.updatedAt} by={settings.data.updatedBy} />
        </>
      ) : null}
    </div>
  );
}
