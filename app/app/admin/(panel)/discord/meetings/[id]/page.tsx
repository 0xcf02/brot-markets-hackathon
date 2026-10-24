/**
 * Purpose: /admin/discord/meetings/<id>, one recorded meeting: behind the guard, its facts, summary, transcript and what
 *          the team can do to it. An id that is not a plain positive number, or one the bot no longer has, is a 404.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { notFound } from "next/navigation";

import { requireAdminSession } from "@/features/admin/access/guard";
import { MeetingIdSchema } from "@/features/admin/discord/bodies";
import { BotUnavailable } from "@/features/admin/discord/bot-unavailable";
import { loadMeeting } from "@/features/admin/discord/load";
import { MeetingPage } from "@/features/admin/discord/meeting-detail";

type Props = { params: Promise<{ id: string }> };

export default async function Page({ params }: Props) {
  await requireAdminSession();
  const id = MeetingIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const read = await loadMeeting(id.data);
  if (!read.ok && read.reason === "rejected" && read.status === 404) notFound();
  return read.ok ? <MeetingPage detail={read.data} /> : <BotUnavailable failure={read} what="Meeting" />;
}
