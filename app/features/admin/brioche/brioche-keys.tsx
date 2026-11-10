/**
 * Purpose: the Brioche tab's keys that work on every page of it (docs/technical/BRIOCHE.md, Q4): / opens the search,
 *          ? the list of shortcuts, 4 goes to "My cards"; and the two buttons that open the same, for the mouse. Mounted
 *          once by the tab's layout. A board's own keys (N, F, E, M, L, D, the arrows, 1 to 3) are use-board-keys.ts.
 *          Nothing happens while a dialog is open or a field has focus (keys.ts).
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

import { Dialog } from "@/components/ui/dialog";
import { VIEWS_COPY } from "./copy-views";
import { isTyping, keyAction } from "./keys";
import { SearchDialog } from "./search-dialog";

const K = VIEWS_COPY.keys;
const kbd = "inline-grid min-w-6 place-items-center rounded-sm border border-line-strong bg-raised px-1.5 font-mono text-xs";

export function BriocheKeys() {
  const router = useRouter();
  const [search, setSearch] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      const a = keyAction({ key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, typing: isTyping(document.activeElement) });
      if (a !== "search" && a !== "help" && a !== "mine") return;
      e.preventDefault();
      if (a === "search") setSearch(true);
      else if (a === "help") setHelp(true);
      else router.push("/admin/brioche/me");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return (
    <>
      <div className="mb-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setSearch(true)}
          className="inline-flex min-h-9 items-center gap-2 rounded-sm border border-line px-3 text-sm text-muted hover:text-text"
        >
          <Search className="size-4" aria-hidden="true" />
          {VIEWS_COPY.search.open}
          <kbd className={kbd}>/</kbd>
        </button>
        <button
          type="button"
          onClick={() => setHelp(true)}
          aria-label={K.open}
          className="grid size-9 place-items-center rounded-sm border border-line font-display font-bold text-muted hover:text-text"
        >
          ?
        </button>
      </div>
      {search ? <SearchDialog open onClose={() => setSearch(false)} /> : null}
      <Dialog open={help} title={K.title} onClose={() => setHelp(false)}>
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          {K.rows.map(([key, what]) => (
            <div key={key} className="contents">
              <dt>
                <kbd className={kbd}>{key}</kbd>
              </dt>
              <dd className="m-0 text-muted">{what}</dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </>
  );
}
