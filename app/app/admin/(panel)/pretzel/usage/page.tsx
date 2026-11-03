/**
 * Purpose: /admin/pretzel/usage?month=YYYY-MM, the Pretzel tab's Usage: behind the guard, a month's metered spend by
 *          key, partner, model and day (the current month without a valid ?month).
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { loadUsage, monthOrNow } from "@/features/admin/pretzel/load";
import { PretzelUnavailable } from "@/features/admin/pretzel/unavailable";
import { PretzelUsage } from "@/features/admin/pretzel/usage";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Page({ searchParams }: Props) {
  await requireAdminSession();
  const read = await loadUsage(monthOrNow((await searchParams).month));
  return read.ok ? <PretzelUsage usage={read.data} /> : <PretzelUnavailable failure={read} what="Usage" />;
}
