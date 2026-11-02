/**
 * Purpose: /admin/brioche/b/<id>, one board: behind the guard, the board and the team read on the server, then drawn
 *          by the client (features/admin/brioche/board-view.tsx), with the card named by `?card=<id>` open.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import { notFound } from "next/navigation";

import { requireAdminSession } from "@/features/admin/access/guard";
import { BoardView } from "@/features/admin/brioche/board-view";
import { isBoardId, loadBoard } from "@/features/admin/brioche/load";
import { BriocheUnavailable } from "@/features/admin/brioche/unavailable";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ card?: string | string[] }> };

export default async function Page({ params, searchParams }: Props) {
  const session = await requireAdminSession();
  const { id } = await params;
  if (!isBoardId(id)) notFound();
  const { card } = await searchParams;
  const read = await loadBoard(id);
  if (!read.ok) return <BriocheUnavailable message={read.message} status={read.status} />;
  const open = typeof card === "string" && isBoardId(card) ? card : null;
  return <BoardView key={id} initial={read.data.view} members={read.data.members} openCard={open} me={session.wallet} />;
}
