/**
 * Purpose: a board's own keys (docs/technical/BRIOCHE.md, Q4; the map is keys.ts): N a new card in the first list (the
 *          Board view first), F the filter field, 1 to 3 the views, the arrows from a card to the next one (across the
 *          columns, the table or the days, by `data-card-column` and `data-card-id`); with a card open, E its title and
 *          M, L, D its people, labels and dates (`data-card-section`); with a card focused, E, M, L or D opens it.
 *          Nothing while a field has focus or another dialog is open.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import { useEffect, useRef } from "react";

import type { ViewName } from "./filters";
import { isTyping, keyAction, neighbour } from "./keys";

type Args = { view: ViewName; choose: (v: ViewName) => void; show: (cardId: string) => void };

const IN_CARD: Record<string, string> = {
  edit: 'textarea[aria-label="Title"]',
  people: '[data-card-section="people"] button',
  labels: '[data-card-section="labels"] button',
  dates: '[data-card-section="dates"] input',
};

const focus = (root: ParentNode, selector: string) => {
  const el = root.querySelector<HTMLElement>(selector);
  el?.focus();
  return Boolean(el);
};

function columns(): string[][] {
  return [...document.querySelectorAll("[data-card-column], [data-testid='brioche-list']")].map((c) =>
    [...c.querySelectorAll<HTMLElement>("[data-card-id]")].map((x) => x.dataset.cardId ?? ""),
  );
}

export function useBoardKeys(args: Args) {
  const latest = useRef(args);
  useEffect(() => {
    latest.current = args;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const press = { key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, shift: e.shiftKey };
      const a = keyAction({ ...press, typing: isTyping(document.activeElement) });
      if (!a || a === "search" || a === "help" || a === "mine" || a === "close") return;
      const { view, choose, show } = latest.current;
      const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (dialog) {
        if (typeof a === "string" && IN_CARD[a] && dialog.dataset.testid === "brioche-card-panel" && focus(dialog, IN_CARD[a]))
          e.preventDefault();
        return;
      }
      const at = (document.activeElement as HTMLElement | null)?.dataset?.cardId;
      if (typeof a === "object") {
        if ("view" in a) choose(a.view);
        else {
          if (!at) return;
          const next = neighbour(columns(), at, a.arrow);
          if (next) focus(document, `[data-card-id="${next}"]`);
        }
        e.preventDefault();
        return;
      }
      if (a === "new") {
        if (view !== "board") choose("board");
        setTimeout(() => document.querySelector<HTMLElement>("[data-testid='brioche-list'] [data-composer='card']")?.click(), 0);
      } else if (a === "filter") focus(document, "#brioche-filter-q");
      else if (at) show(at);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
