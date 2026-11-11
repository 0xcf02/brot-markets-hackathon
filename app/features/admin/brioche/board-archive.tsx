/**
 * Purpose: a board's archive (BRIOCHE.md §1.1, "Archived items can be found and restored"): a button in the board's
 *          header opens a panel with the archived lists and cards, newest first, each with Restore. A card whose list
 *          is still archived says to restore the list first (the service refuses it too). A restore reads the board
 *          again, here and, through the live stream, on the others' pages.
 * Version: 0.1.0
 * Sprint:  Brioche Q2, 2026-11-02
 */
"use client";

import { useEffect, useRef, useState } from "react";
import { Archive, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { api } from "./api";
import { when } from "./bits";
import { PARTS } from "./copy-parts";
import type { Archived } from "./types";

const T = PARTS.archive;

export function BoardArchive({ boardId, onRestored }: { boardId: string; onRestored: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Archived | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const r = await api<Archived>("GET", `boards/${boardId}/archive`);
    if (r.ok) setData(r.data);
    else setError(r.refusal.message);
  };
  // The dialog exists only once `open` renders it; the read starts with the click that opens it.
  useEffect(() => {
    if (open) ref.current?.showModal();
  }, [open]);

  const restore = async (path: string, body: Record<string, unknown>) => {
    const r = await api("PATCH", path, { ...body, archived: false });
    if (!r.ok) return setError(r.refusal.message);
    setError(null);
    onRestored();
    await load();
  };

  return (
    <>
      <Button
        variant="secondary"
        small
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        <Archive className="size-4" aria-hidden="true" />
        {T.open}
      </Button>
      {open ? (
        <dialog
          ref={ref}
          onClose={() => setOpen(false)}
          onClick={(e) => e.target === ref.current && ref.current?.close()}
          aria-label={T.heading}
          className="m-auto w-[min(640px,calc(100vw-32px))] max-h-[85vh] overflow-y-auto rounded-[var(--r-lg)] border border-line bg-panel p-0 text-text shadow-[var(--shadow-pop)] backdrop:bg-[var(--scrim)]"
        >
          <div className="sticky top-0 flex items-center gap-2 border-b border-line bg-panel px-5 py-3">
            <h2 className="m-0 font-display text-xl font-bold">{T.heading}</h2>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              aria-label={T.close}
              className="ml-auto grid size-9 place-items-center rounded-sm text-muted hover:text-text"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-5 px-5 py-4">
            {error ? <p className="m-0 text-sm text-error" role="alert">{error}</p> : null}
            {!data ? (
              <p className="m-0 text-sm text-dim">…</p>
            ) : !data.lists.length && !data.cards.length ? (
              <p className="m-0 text-sm text-dim">{T.none}</p>
            ) : (
              <>
                {data.lists.length ? (
                  <section className="grid min-w-0 grid-cols-1 gap-1.5">
                    <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-dim">{T.lists}</h3>
                    {data.lists.map((l) => (
                      <div key={l.id} className="flex min-w-0 items-center gap-3 rounded-sm px-2 py-1.5 hover:bg-row-hover">
                        <span className="min-w-0 flex-1 truncate text-sm">{l.title}</span>
                        <span className="text-xs text-dim" suppressHydrationWarning>{when(l.archivedAt)}</span>
                        <Button small variant="secondary" onClick={() => void restore(`lists/${l.id}`, {})}>
                          {T.restore}
                        </Button>
                      </div>
                    ))}
                  </section>
                ) : null}
                {data.cards.length ? (
                  <section className="grid min-w-0 grid-cols-1 gap-1.5">
                    <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-dim">{T.cards}</h3>
                    {data.cards.map((c) => (
                      <div key={c.id} className="flex min-w-0 flex-wrap items-center gap-3 rounded-sm px-2 py-1.5 hover:bg-row-hover">
                        <span className="min-w-0 flex-1 truncate text-sm">
                          <span className="font-display font-bold text-dim">#{c.shortId}</span> {c.title}
                          <span className="text-xs text-dim"> · {c.listTitle}</span>
                        </span>
                        {c.listArchived ? (
                          <span className="text-xs text-dim">{T.needsList(c.listTitle)}</span>
                        ) : (
                          <Button small variant="secondary" onClick={() => void restore(`cards/${c.id}`, { version: c.version })}>
                            {T.restore}
                          </Button>
                        )}
                      </div>
                    ))}
                  </section>
                ) : null}
              </>
            )}
          </div>
        </dialog>
      ) : null}
    </>
  );
}
