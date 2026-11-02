/**
 * Purpose: the Brioche tab's first page: the boards, starred ones first, each a tile with its colour band, its open and
 *          late cards and a star (the caller's own); a form for a new board (name and colour), which opens it once made;
 *          the mascot, tapping his foot, when there is no board yet; and the archived boards, to restore (archived-boards.tsx).
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Notice } from "@/components/ui/notice";
import { api } from "./api";
import { ArchivedBoards } from "./archived-boards";
import { Baked } from "./bits";
import { BRIOCHE } from "./copy";
import { COLORS, PALETTE } from "./palette";
import type { Board, Color } from "./types";

const B = BRIOCHE.boards;

function Tile({ board, onStar }: { board: Board; onStar: () => void }) {
  return (
    <li className="relative list-none overflow-hidden rounded-[var(--r-lg)] border border-line bg-panel transition-colors hover:border-line-strong">
      <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: PALETTE[board.color].bar }} aria-hidden="true" />
      <Link href={`/admin/brioche/b/${board.id}`} className="block py-4 pl-6 pr-12" data-testid="brioche-board-tile">
        <span className="block truncate font-display text-xl font-bold text-text">{board.title}</span>
        <span className="mt-1 flex gap-3 text-xs text-muted">
          {B.open(board.open)}
          {board.late > 0 ? <span className="font-semibold text-no-fg">{B.late(board.late)}</span> : null}
        </span>
      </Link>
      <button
        type="button"
        onClick={onStar}
        aria-pressed={board.starred}
        aria-label={board.starred ? B.unstar : B.star}
        className="absolute right-2 top-3 grid size-9 place-items-center rounded-sm text-dim hover:text-accent"
      >
        <Star className={cx("size-4", board.starred && "fill-accent text-accent")} aria-hidden="true" />
      </button>
    </li>
  );
}

export function BriocheHome({ initial }: { initial: Board[] }) {
  const router = useRouter();
  const [boards, setBoards] = useState(initial);
  const [title, setTitle] = useState("");
  const [color, setColor] = useState<Color>("crust");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const star = async (b: Board) => {
    setBoards((all) => all.map((x) => (x.id === b.id ? { ...x, starred: !b.starred } : x)));
    const r = await api("PATCH", `boards/${b.id}`, { starred: !b.starred });
    if (!r.ok) {
      setError(r.refusal.message);
      setBoards((all) => all.map((x) => (x.id === b.id ? { ...x, starred: b.starred } : x)));
    }
  };

  const create = async () => {
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true);
    const r = await api<{ id: string }>("POST", "boards", { title: t, color });
    setBusy(false);
    if (r.ok) router.push(`/admin/brioche/b/${r.data.id}`);
    else setError(r.refusal.message);
  };

  const starred = boards.filter((b) => b.starred);
  const others = boards.filter((b) => !b.starred);
  const grid = "m-0 grid grid-cols-1 gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3";

  return (
    <div className="space-y-6" data-testid="brioche-home">
      {error ? (
        <Notice tone="warn" onClose={() => setError(null)}>
          {error}
        </Notice>
      ) : null}
      {boards.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[var(--r-lg)] border border-dashed border-line-strong px-4 py-8 text-center">
          <Baked pose="tapping" width={180} />
          <p className="m-0 font-display text-2xl font-bold">{B.none}</p>
          <p className="m-0 max-w-md text-sm text-muted">{B.noneText}</p>
        </div>
      ) : null}
      {starred.length > 0 ? (
        <section className="space-y-2">
          <h2 className="m-0 text-xs font-semibold uppercase tracking-wider text-dim">{B.starred}</h2>
          <ul className={grid}>
            {starred.map((b) => (
              <Tile key={b.id} board={b} onStar={() => void star(b)} />
            ))}
          </ul>
        </section>
      ) : null}
      {others.length > 0 ? (
        <section className="space-y-2">
          <h2 className="m-0 text-xs font-semibold uppercase tracking-wider text-dim">{B.others}</h2>
          <ul className={grid}>
            {others.map((b) => (
              <Tile key={b.id} board={b} onStar={() => void star(b)} />
            ))}
          </ul>
        </section>
      ) : null}
      <form
        className="grid min-w-0 grid-cols-1 max-w-xl gap-3 rounded-[var(--r-lg)] border border-line bg-panel p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <h2 className="m-0 font-display text-lg font-bold">{B.newBoard}</h2>
        <input
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={B.namePlaceholder}
          aria-label={B.newBoard}
          className="min-h-10 rounded-[var(--r)] border border-field-line bg-panel px-3 text-sm text-text outline-none focus:border-accent"
        />
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={PALETTE[c].name}
              title={PALETTE[c].name}
              onClick={() => setColor(c)}
              className={cx(
                "size-8 rounded-full border-2",
                color === c ? "border-text" : "border-transparent hover:border-line-strong",
              )}
              style={{ background: PALETTE[c].bar }}
            />
          ))}
        </div>
        <div>
          <Button type="submit" disabled={!title.trim() || busy}>
            {B.create}
          </Button>
        </div>
      </form>
      <ArchivedBoards onRestored={(b) => setBoards((all) => [...all, b])} />
    </div>
  );
}
