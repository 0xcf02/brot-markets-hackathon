/**
 * Purpose: /admin/pretzel/orders/<id>, one order's thread: behind the guard, the conversation with the chef, a reply
 *          and the close. An id that is not a UUID, or an order that is not the partner's own, is a 404. From F3, the
 *          order's artifacts under the thread, when the stations answer.
 * Version: 0.2.0
 * Sprint:  Pretzel F2 (2026-11-02), F3 (2026-11-03)
 */
import { notFound } from "next/navigation";

import { requireAdminSession } from "@/features/admin/access/guard";
import { ArtifactStrip } from "@/features/admin/pretzel/artifacts";
import { loadOrder } from "@/features/admin/pretzel/chef-load";
import { loadArtifacts } from "@/features/admin/pretzel/station-load";
import { OrderThread } from "@/features/admin/pretzel/order-thread";
import { PretzelUnavailable } from "@/features/admin/pretzel/unavailable";

type Props = { params: Promise<{ id: string }> };

export default async function Page({ params }: Props) {
  await requireAdminSession();
  const id = (await params).id;
  const [read, made] = await Promise.all([loadOrder(id), loadArtifacts(id)]);
  if (!read || (!read.ok && read.reason === "rejected" && read.status === 404)) notFound();
  if (!read.ok) return <PretzelUnavailable failure={read} what="Order" />;
  // Without the stations (F3 not installed, or Pretzel did not answer this read) the thread shows on its own.
  return <OrderThread detail={read.data}>{made?.ok ? <ArtifactStrip data={made.data} /> : null}</OrderThread>;
}
