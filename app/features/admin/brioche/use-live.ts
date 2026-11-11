/**
 * Purpose: a board's live changes in the browser: one EventSource on the board's stream (the panel's route relays
 *          brot-brioche's server-sent events), each `change` handed to `onChange`, and whether the stream is open now.
 *          The browser reconnects by itself after a drop (the stream asks for 3 seconds); a page in the background keeps
 *          it, and a page that leaves closes it.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
"use client";

import { useEffect, useRef, useState } from "react";

import { apiUrl } from "./api";
import type { LiveEvent } from "./types";

export function useLive(boardId: string, onChange: (event: LiveEvent) => void): boolean {
  const [open, setOpen] = useState(false);
  const handler = useRef(onChange);
  useEffect(() => {
    handler.current = onChange;
  }, [onChange]);
  useEffect(() => {
    const source = new EventSource(apiUrl(`boards/${boardId}/events`));
    source.onopen = () => setOpen(true);
    source.onerror = () => setOpen(false);
    source.addEventListener("change", (message) => {
      try {
        handler.current(JSON.parse((message as MessageEvent<string>).data) as LiveEvent);
      } catch {
        // A malformed event is ignored; the next one reads the board again anyway.
      }
    });
    return () => source.close();
  }, [boardId]);
  return open;
}
