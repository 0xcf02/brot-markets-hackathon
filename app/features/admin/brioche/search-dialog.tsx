/**
 * Purpose: the search across every board (docs/technical/BRIOCHE.md, Q4), in the panel's dialog: the words go to the
 *          service as they are typed (after a 200 ms pause; a late answer to older words is dropped), the archived only
 *          when asked; each hit says its number, board and list, and the passage that matched with the words marked,
 *          and opens the card on its board.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import { useRef, useState } from "react";
import Link from "next/link";

import { Dialog } from "@/components/ui/dialog";
import { api } from "./api";
import { VIEWS_COPY } from "./copy-views";
import { pieces } from "./mine-logic";
import type { Hit } from "./types";

const S = VIEWS_COPY.search;

function Passage({ hit }: { hit: Hit }) {
  return (
    <>
      {pieces(hit.snippet, hit.marks).map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded-[2px] bg-st-review-bg px-0.5 text-st-review-fg">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [words, setWords] = useState("");
  const [archived, setArchived] = useState(false);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const asked = useRef(0);

  const run = (text: string, withArchived: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    const q = text.trim();
    const n = ++asked.current;
    if (!q) {
      setHits(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    timer.current = setTimeout(async () => {
      const r = await api<{ hits: Hit[] }>("GET", `search?q=${encodeURIComponent(q)}${withArchived ? "&archived=1" : ""}`);
      if (n !== asked.current) return;
      setBusy(false);
      setError(r.ok ? null : r.refusal.message);
      setHits(r.ok ? r.data.hits : []);
    }, 200);
  };

  return (
    <Dialog open={open} title={S.label} onClose={onClose}>
      <div className="grid gap-3" data-testid="brioche-search">
        <input
          type="search"
          autoFocus
          value={words}
          maxLength={100}
          placeholder={S.placeholder}
          aria-label={S.label}
          onChange={(e) => {
            setWords(e.target.value);
            run(e.target.value, archived);
          }}
          className="min-h-11 w-full rounded-sm border border-field-line bg-panel px-3 text-base text-text"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>{S.hint}</span>
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => {
                setArchived(e.target.checked);
                run(words, e.target.checked);
              }}
            />
            {S.archived}
          </label>
        </div>
        <p className="m-0 text-sm text-dim" role="status">
          {busy ? S.searching : error ?? (hits && hits.length === 0 ? S.none : "")}
        </p>
        {hits && hits.length ? (
          <ul className="m-0 grid gap-0.5 p-0">
            {hits.map((h) => (
              <li key={h.id} className="list-none">
                <Link href={`/admin/brioche/b/${h.boardId}?card=${h.id}`} onClick={onClose} className="block rounded-sm px-2 py-2 hover:bg-row-hover">
                  <span className="flex flex-wrap gap-x-2 text-xs text-dim">
                    <span className="font-display font-bold">#{h.shortId}</span>
                    <span>
                      {h.boardTitle} · {h.listTitle}
                    </span>
                    {h.archived ? <span className="rounded-full bg-raised px-1.5">{S.archivedTag}</span> : null}
                  </span>
                  <span className="block font-medium text-text">{h.where === "title" ? <Passage hit={h} /> : h.title}</span>
                  {h.where !== "title" && h.where !== "number" ? (
                    <span className="block text-sm text-muted">
                      <span className="text-dim">{S.where[h.where]}: </span>
                      <Passage hit={h} />
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Dialog>
  );
}
