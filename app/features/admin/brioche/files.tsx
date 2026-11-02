/**
 * Purpose: a card's files in its panel: "Add files" (several at once, sent one by one, each refusal said in words),
 *          the images as a gallery (the cover marked, any image made the cover or the cover removed), the other files
 *          as a list to download, and the delete of any of them after a question. Every file comes from the panel's
 *          own route after sign-in, never from a public address.
 * Version: 0.1.0
 * Sprint:  Brioche Q2, 2026-11-02
 */
"use client";

import { useRef, useState } from "react";
import { Download, Image as ImageIcon, Paperclip, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { apiUrl, upload } from "./api";
import type { Run } from "./card-parts";
import { PARTS } from "./copy-parts";
import type { Card, FileInfo } from "./types";

const T = PARTS.files;

export const sizeOf = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

type Props = { card: Card; run: Run; onCard: (card: Card) => void; onError: (message: string) => void };

export function Files({ card, run, onCard, onError }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(0);
  const images = card.files.filter((f) => f.image);
  const others = card.files.filter((f) => !f.image);
  const remove = (f: FileInfo) => window.confirm(T.removeAsk(f.name)) && void run("DELETE", `files/${f.id}`);

  const add = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    for (const [i, file] of files.entries()) {
      setSending(files.length - i);
      const r = await upload<Card>(card.id, file);
      if (r.ok) onCard(r.data);
      else onError(`${file.name}: ${r.refusal.message}`);
    }
    setSending(0);
    if (input.current) input.current.value = "";
  };

  return (
    <section className="grid min-w-0 grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="m-0 flex items-center gap-2 font-display text-lg font-bold">
          <Paperclip className="size-4 text-dim" aria-hidden="true" />
          {T.heading}
        </h3>
        <Button variant="secondary" small className="ml-auto" disabled={sending > 0} onClick={() => input.current?.click()}>
          {sending ? T.adding(sending) : T.add}
        </Button>
        <input ref={input} type="file" multiple hidden onChange={(e) => void add(e.target.files)} />
      </div>
      {images.length ? (
        <ul className="m-0 grid grid-cols-2 gap-2 p-0 sm:grid-cols-3">
          {images.map((f) => {
            const cover = card.cover === f.id;
            return (
              <li key={f.id} className={cx("grid list-none gap-1 rounded-[var(--r)] border p-1", cover ? "border-accent" : "border-line")}>
                <a href={apiUrl(`files/${f.id}`)} target="_blank" rel="noopener noreferrer" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a card's own image, served by the panel's route */}
                  <img src={apiUrl(`files/${f.id}`)} alt={f.name} className="aspect-video w-full rounded-sm object-cover" />
                </a>
                <span className="flex items-center gap-1 px-1 text-[11px] text-dim">
                  <span className="min-w-0 flex-1 truncate" title={f.name}>
                    {cover ? <strong className="text-accent">{T.cover} · </strong> : null}
                    {f.name}
                  </span>
                  <button
                    type="button"
                    title={cover ? T.noCover : T.makeCover}
                    aria-label={cover ? T.noCover : T.makeCover}
                    onClick={() => void run("POST", `cards/${card.id}/cover`, { file: cover ? null : f.id })}
                    className="grid size-7 place-items-center rounded-sm hover:text-text"
                  >
                    <ImageIcon className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title={T.remove}
                    aria-label={T.remove}
                    onClick={() => remove(f)}
                    className="grid size-7 place-items-center rounded-sm hover:text-text"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {others.length ? (
        <ul className="m-0 grid min-w-0 grid-cols-1 gap-1 p-0">
          {others.map((f) => (
            <li key={f.id} className="flex min-w-0 list-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-row-hover">
              <a href={apiUrl(`files/${f.id}`)} download={f.name} className="flex min-w-0 flex-1 items-center gap-2 text-text">
                <Download className="size-4 shrink-0 text-dim" aria-hidden="true" />
                <span className="truncate">{f.name}</span>
                <span className="shrink-0 text-xs text-dim">{sizeOf(f.bytes)}</span>
              </a>
              <button
                type="button"
                title={T.remove}
                aria-label={T.remove}
                onClick={() => remove(f)}
                className="grid size-8 place-items-center rounded-sm text-dim hover:text-text"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!card.files.length ? <p className="m-0 text-sm text-dim">{T.none} {T.limits}</p> : null}
    </section>
  );
}
