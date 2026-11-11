/**
 * Purpose: /admin/pretzel/kitchen, the signed-in partner's own sandbox: behind the guard, its state, start, stop and
 *          rebuild, the first-time sign-in steps and the console (features/admin/pretzel/kitchen.tsx).
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { loadKitchen } from "@/features/admin/pretzel/chef-load";
import { KitchenView } from "@/features/admin/pretzel/kitchen";
import { PretzelUnavailable } from "@/features/admin/pretzel/unavailable";

export default async function Page() {
  await requireAdminSession();
  const read = await loadKitchen();
  return read.ok ? <KitchenView kitchen={read.data} /> : <PretzelUnavailable failure={read} what="Kitchen" />;
}
