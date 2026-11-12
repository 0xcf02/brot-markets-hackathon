/**
 * Purpose: the live token list in a client component (Sprint 43 §7.4): fetched once per page load from the read API
 *          (live.ts) and shared by every component that asks, so a box remounted or a template switched back does not
 *          fetch again. Loading, ready or failed; a failure leaves the box with the paste alone.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker)
 */
"use client";

import { useEffect, useState } from "react";

import { fetchLiveList, type LiveList } from "./live";

/** `minutes`: how old the list was when it arrived, for the line under the box. */
export type LiveState =
  { status: "loading" } | { status: "failed" } | { status: "ready"; list: LiveList; minutes: number };

let shared: Promise<LiveList | null> | null = null;

export function useLiveList(): LiveState {
  const [state, setState] = useState<LiveState>({ status: "loading" });
  useEffect(() => {
    let live = true;
    shared ??= fetchLiveList().then((list) => {
      if (!list) shared = null; // a failure is asked again on the next mount
      return list;
    });
    void shared.then((list) => {
      if (!live) return;
      const minutes = list ? Math.max(0, Math.floor((Date.now() / 1_000 - list.builtAt) / 60)) : 0;
      setState(list ? { status: "ready", list, minutes } : { status: "failed" });
    });
    return () => {
      live = false;
    };
  }, []);
  return state;
}
