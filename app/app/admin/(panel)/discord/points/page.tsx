/**
 * Purpose: /admin/discord/points, the Bot-Discord tab's Points: behind the guard, the manual award form, the
 *          leaderboard and the recent awards, and the three point values (bug fixed, security issue fixed, idea
 *          adopted) bounded by the bot's limits. The two reads run together; either failing says so in its place.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { AwardForm } from "@/features/admin/discord/award-form";
import { BotUnavailable } from "@/features/admin/discord/bot-unavailable";
import { loadPoints, loadSettings } from "@/features/admin/discord/load";
import { PointsBoards } from "@/features/admin/discord/points";
import { POINT_FIELDS } from "@/features/admin/discord/settings-fields";
import { SettingsForm } from "@/features/admin/discord/settings-form";
import { SettingsNote } from "@/features/admin/discord/settings-note";

export default async function Page() {
  await requireAdminSession();
  const [points, settings] = await Promise.all([loadPoints(), loadSettings()]);
  if (!points.ok) return <BotUnavailable failure={points} what="Points" />;
  return (
    <div className="space-y-5" data-testid="bot-points-page">
      <AwardForm />
      <PointsBoards data={points.data} />
      {settings.ok ? (
        <>
          <SettingsForm
            group="points"
            title="Point values"
            hint="paid by the bot"
            fields={POINT_FIELDS}
            values={settings.data.settings.points}
            limits={settings.data.limits}
          />
          <SettingsNote at={settings.data.updatedAt} by={settings.data.updatedBy} />
        </>
      ) : (
        <BotUnavailable failure={settings} what="Point values" />
      )}
    </div>
  );
}
