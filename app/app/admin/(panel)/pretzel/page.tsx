/**
 * Purpose: /admin/pretzel, the Pretzel tab's Connections: behind the guard, this month's keys read from Pretzel on the
 *          server (features/admin/pretzel), or what to check when Pretzel cannot be read.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { PretzelConnections } from "@/features/admin/pretzel/connections";
import { loadOverview, monthOrNow } from "@/features/admin/pretzel/load";
import { PretzelUnavailable } from "@/features/admin/pretzel/unavailable";

export default async function Page() {
  await requireAdminSession();
  const read = await loadOverview(monthOrNow(null));
  return read.ok ? (
    <PretzelConnections overview={read.data} />
  ) : (
    <PretzelUnavailable failure={read} what="Connections" />
  );
}
