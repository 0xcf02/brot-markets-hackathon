/**
 * Purpose: /admin/brioche/b/<id>, one board: behind the guard, the board and the team read on the server, then drawn
 *          by the client (features/admin/brioche/board-view.tsx), with the card named by `?card=<id>` open. From Q4 the
 *          view and the filters in the address (`view`, `who`, `label`, `due`, `q`) are handed over too; the board is
 *          keyed by the open card as well, so a search hit on the same board opens its card.
 * Version: 0.2.0
 * Sprint:  Brioche Q1, 2026-11-01; Q4, 2026-11-02
 */
import { notFound } from "next/navigation";

import { requireAdminSession } from "@/features/admin/access/guard";
import { BoardView } from "@/features/admin/brioche/board-view";
import { isBoardId, loadBoard } from "@/features/admin/brioche/load";
import { BriocheUnavailable } from "@/features/admin/brioche/unavailable";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const KEPT = ["view", "who", "label", "due", "q"] as const;

export default async function Page({ params, searchParams }: Props) {
  const session = await requireAdminSession();
  const { id } = await params;
  if (!isBoardId(id)) notFound();
  const given = await searchParams;
  const read = await loadBoard(id);
  if (!read.ok) return <BriocheUnavailable message={read.message} status={read.status} />;
  const card = given.card;
  const open = typeof card === "string" && isBoardId(card) ? card : null;
  const query = new URLSearchParams();
  for (const k of KEPT) {
    const v = given[k];
    if (typeof v === "string") query.set(k, v);
  }
  return (
    <BoardView
      key={`${id}-${open ?? ""}`}
      initial={read.data.view}
      members={read.data.members}
      openCard={open}
      me={session.wallet}
      query={query.toString()}
    />
  );
}
