/**
 * Purpose: /admin, the team's dashboard: the metrics read on the server behind the guard (features/admin/dashboard),
 *          rendered again on each request and every 30 seconds while the tab is open. Nothing here is cached.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { Dashboard } from "@/features/admin/dashboard/dashboard";
import { loadAdminMetrics } from "@/features/admin/dashboard/load";
import { MetricsUnavailable } from "@/features/admin/dashboard/metrics-unavailable";

export default async function Page() {
  const read = await loadAdminMetrics();
  return read.ok ? <Dashboard metrics={read.metrics} /> : <MetricsUnavailable read={read} />;
}
