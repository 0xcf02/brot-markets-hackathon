/**
 * Purpose: /admin/pretzel/history, the Pretzel tab's History: behind the guard, the last changes Pretzel recorded.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { PretzelHistory } from "@/features/admin/pretzel/history";
import { loadAudit } from "@/features/admin/pretzel/load";
import { PretzelUnavailable } from "@/features/admin/pretzel/unavailable";

export default async function Page() {
  await requireAdminSession();
  const read = await loadAudit();
  return read.ok ? <PretzelHistory audit={read.data} /> : <PretzelUnavailable failure={read} what="History" />;
}
