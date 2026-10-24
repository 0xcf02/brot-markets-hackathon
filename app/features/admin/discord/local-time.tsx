/**
 * Purpose: a moment the bot recorded (milliseconds since 1970), in the reader's own time zone and words once the page
 *          runs in the browser, and in UTC in the server's render (so the two never disagree during hydration); the
 *          exact instant in the title and in `dateTime`.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import { useSyncExternalStore } from "react";

const never = () => () => undefined;

export function LocalTime({ ms, date }: { ms: number; date?: boolean }) {
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const at = new Date(ms);
  const iso = at.toISOString();
  const text = inBrowser
    ? at.toLocaleString(undefined, date ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" })
    : `${iso.slice(0, date ? 10 : 16).replace("T", " ")} UTC`;
  return (
    <time dateTime={iso} title={iso} className="whitespace-nowrap">
      {text}
    </time>
  );
}
