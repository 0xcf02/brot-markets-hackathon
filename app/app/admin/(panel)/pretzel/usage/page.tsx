/**
 * Purpose: /admin/pretzel/usage?month=YYYY-MM, the Pretzel tab's Usage: behind the guard, a month's metered spend by
 *          key, partner, model and day (the current month without a valid ?month). From F3, the Stations box (the
 *          team's video ceiling, this month), when the stations answer.
 * Version: 0.2.0
 * Sprint:  Pretzel F1 (2026-11-01), F3 (2026-11-03)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { loadUsage, monthOrNow } from "@/features/admin/pretzel/load";
import { loadStations } from "@/features/admin/pretzel/station-load";
import { StationsBox } from "@/features/admin/pretzel/stations-box";
import { PretzelUnavailable } from "@/features/admin/pretzel/unavailable";
import { PretzelUsage } from "@/features/admin/pretzel/usage";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Page({ searchParams }: Props) {
  await requireAdminSession();
  const [read, stations] = await Promise.all([loadUsage(monthOrNow((await searchParams).month)), loadStations()]);
  if (!read.ok) return <PretzelUnavailable failure={read} what="Usage" />;
  return (
    <div className="space-y-5">
      {stations.ok ? <StationsBox stations={stations.data} /> : null}
      <PretzelUsage usage={read.data} />
    </div>
  );
}
