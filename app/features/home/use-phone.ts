/**
 * Purpose: whether the home page is drawn at a phone's width (700 px and under, as ui/cards.css draws the phone), followed
 *          as it changes; false on the server. The "Open now" row picks its slide by it (2026-11-14), so a phone mounts
 *          only the phone's slide and the wide slide's live read never runs twice.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-14
 */
"use client";

import { useSyncExternalStore } from "react";

const PHONE = "(max-width: 700px)";

const subscribe = (notify: () => void) => {
  const query = matchMedia(PHONE);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};

export const usePhone = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => matchMedia(PHONE).matches,
    () => false,
  );
