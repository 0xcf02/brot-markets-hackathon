/**
 * Purpose: the Brioche pages' reads on the server, before they draw: the boards, one board whole, one card (for a
 *          card's own link) and the team, from brot-brioche as the signed-in wallet. Each answer is the data or the
 *          refusal in words (not configured, unreachable, refused, or the service's own sentence), never an exception,
 *          and never the URL or the token. From Q3, the inbox's first page and the partner's notice settings. From Q4,
 *          "My cards".
 * Version: 0.3.0
 * Sprint:  Brioche Q1, 2026-11-01; Q3 and Q4, 2026-11-02
 */
import "server-only";

import { requireAdminSession } from "../access/guard";
import { adminSettings } from "../access/settings";
import { BRIOCHE } from "./copy";
import type { InboxPage, NoticeSettings } from "./notice-types";
import type { Board, BoardView, Card, Member, Mine } from "./types";

export type Read<T> = { ok: true; data: T } | { ok: false; status: number | null; message: string };

async function read<T>(path: string): Promise<Read<T>> {
  const session = await requireAdminSession();
  const service = adminSettings()?.brioche;
  if (!service) return { ok: false, status: null, message: BRIOCHE.refusals.brioche_off };
  let answer: Response;
  try {
    answer = await fetch(`${service.url}/internal/brioche/${path}`, {
      headers: { authorization: `Bearer ${service.token}`, "x-brot-actor": encodeURIComponent(session.wallet) },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    return { ok: false, status: null, message: BRIOCHE.refusals.unreachable };
  }
  const json = (await answer.json().catch(() => null)) as (T & { message?: string }) | null;
  if (answer.status === 401) return { ok: false, status: 401, message: BRIOCHE.refusals.refused };
  if (!answer.ok || json === null)
    return { ok: false, status: answer.status, message: json?.message ?? BRIOCHE.refusals.unreachable };
  return { ok: true, data: json };
}

export const loadBoards = async () => {
  const [boards, members] = await Promise.all([read<{ boards: Board[] }>("boards"), loadMembers()]);
  if (!boards.ok) return boards;
  return { ok: true as const, data: { boards: boards.data.boards, members: members.ok ? members.data : [] } };
};

export const loadBoard = async (id: string) => {
  const [view, members] = await Promise.all([read<BoardView>(`boards/${id}`), loadMembers()]);
  if (!view.ok) return view;
  return { ok: true as const, data: { view: view.data, members: members.ok ? members.data : [] } };
};

export const loadCard = (id: string) => read<Card>(`cards/${id}`);

/** The inbox's first page (50), the team for names, and the kinds' labels for the filter (Q3). */
export const loadInbox = async () => {
  const [page, members, settings] = await Promise.all([
    read<InboxPage>("notices"),
    loadMembers(),
    read<NoticeSettings>("me/settings"),
  ]);
  if (!page.ok) return page;
  const kinds = settings.ok ? settings.data.kinds : [];
  return { ok: true as const, data: { page: page.data, members: members.ok ? members.data : [], kinds } };
};

export const loadNoticeSettings = () => read<NoticeSettings>("me/settings");

/** "My cards" and the team for the people's marks (Q4). */
export const loadMine = async () => {
  const [mine, members] = await Promise.all([read<Mine>("me/cards"), loadMembers()]);
  if (!mine.ok) return mine;
  return { ok: true as const, data: { mine: mine.data, members: members.ok ? members.data : [] } };
};

async function loadMembers(): Promise<Read<Member[]>> {
  const r = await read<{ members: Member[] }>("members");
  return r.ok ? { ok: true, data: r.data.members } : r;
}

export const isBoardId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
