/**
 * Purpose: /admin/pretzel/orders/<id>, one order's thread: behind the guard, the conversation with the chef, a reply
 *          and the close. An id that is not a UUID, or an order that is not the partner's own, is a 404.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { notFound } from "next/navigation";

import { requireAdminSession } from "@/features/admin/access/guard";
import { loadOrder } from "@/features/admin/pretzel/chef-load";
import { OrderThread } from "@/features/admin/pretzel/order-thread";
import { PretzelUnavailable } from "@/features/admin/pretzel/unavailable";

type Props = { params: Promise<{ id: string }> };

export default async function Page({ params }: Props) {
  await requireAdminSession();
  const read = await loadOrder((await params).id);
  if (!read || (!read.ok && read.reason === "rejected" && read.status === 404)) notFound();
  return read.ok ? <OrderThread detail={read.data} /> : <PretzelUnavailable failure={read} what="Order" />;
}
