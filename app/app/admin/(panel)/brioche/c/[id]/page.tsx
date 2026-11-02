/**
 * Purpose: /admin/brioche/c/<id>, a card's own link (the one shared in a message or a notice): behind the guard, it
 *          finds the card's board and opens the board with that card's panel.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import { notFound, redirect } from "next/navigation";

import { requireAdminSession } from "@/features/admin/access/guard";
import { isBoardId, loadCard } from "@/features/admin/brioche/load";
import { BriocheUnavailable } from "@/features/admin/brioche/unavailable";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminSession();
  const { id } = await params;
  if (!isBoardId(id)) notFound();
  const read = await loadCard(id);
  if (!read.ok) return <BriocheUnavailable message={read.message} status={read.status} />;
  redirect(`/admin/brioche/b/${read.data.boardId}?card=${id}`);
}
