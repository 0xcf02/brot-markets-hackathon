/**
 * Purpose: a price account's recorded updates over one range, kept fresh for the live chart (2026-11-13): read once
 *          when the account or the range changes and every 20 seconds while the chart is the one on screen (`active`,
 *          the carousel's current slide), so the slides out of view ask nothing more. A failed refresh keeps the last
 *          line it drew; a first read that fails says so, and the chart shows the price read now alone.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-13
 */
"use client";

import { useEffect, useState } from "react";

import { API_BASE } from "@/lib/api-client";
import { fetchHistory, type History, type Range } from "./history";

export type FeedHistoryState = { status: "loading" } | { status: "failed" } | { status: "ready"; history: History };

const EVERY_MS = 20_000;
const LOADING: FeedHistoryState = { status: "loading" };

export function useFeedHistory(account: string, range: Range, active: boolean): FeedHistoryState {
  const key = `${account}:${range}`;
  const [state, setState] = useState<{ key: string; value: FeedHistoryState }>({ key: "", value: LOADING });
  useEffect(() => {
    let live = true;
    const load = () =>
      void fetchHistory(account, range, API_BASE).then((history) => {
        if (!live) return;
        setState((was) => {
          if (history) return { key, value: { status: "ready", history } };
          // A failed refresh keeps the line already drawn for this account and range.
          return was.key === key && was.value.status === "ready" ? was : { key, value: { status: "failed" } };
        });
      });
    load();
    const timer = active ? setInterval(load, EVERY_MS) : null;
    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, [account, range, active, key]);
  return state.key === key ? state.value : LOADING;
}
