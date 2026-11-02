/**
 * Purpose: /admin/pretzel/orders, the signed-in partner's orders to the chef: behind the guard, a new order and the
 *          last 50 (features/admin/pretzel/orders.tsx).
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { loadOrders } from "@/features/admin/pretzel/chef-load";
import { OrdersView } from "@/features/admin/pretzel/orders";
import { PretzelUnavailable } from "@/features/admin/pretzel/unavailable";

export default async function Page() {
  await requireAdminSession();
  const read = await loadOrders();
  return read.ok ? <OrdersView orders={read.data.orders} /> : <PretzelUnavailable failure={read} what="Orders" />;
}
