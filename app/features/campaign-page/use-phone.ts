/**
 * Purpose: whether the campaign page lays out for a phone (under 860 px: one column in the spec's phone order), from
 *          the browser's media query, and false on the server. Split from campaign-page.tsx (Sprint 34).
 * Version: 0.1.0
 * Sprint:  11 (site: campaign page and entry); 34
 */
import { useSyncExternalStore } from "react";

const PHONE = "(max-width: 860px)";
const subscribe = (notify: () => void) => {
  const query = matchMedia(PHONE);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};

export const usePhone = () =>
  useSyncExternalStore(
    subscribe,
    () => matchMedia(PHONE).matches,
    () => false,
  );
