/**
 * Purpose: the notification bell in the top bar of every panel page (docs/technical/BRIOCHE.md §2.2): the number of
 *          the partner's unread notices, read every 30 seconds, when the tab comes back into view, and at once when
 *          another screen of the panel reads some (tellUnread); a link to the inbox. Drawn only once the board has
 *          answered, so a server without Brioche, or a wallet the board does not know, shows no bell at all.
 * Version: 0.1.0
 * Sprint:  Brioche Q3, 2026-11-02
 */
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { api } from "./api";
import { NOTICES } from "./copy-notices";
import { bellCount } from "./notice-logic";

const EVENT = "brioche:unread";
const EVERY_MS = 30_000;

/** Tells the bell the new unread count, after a screen marked notices read. */
export const tellUnread = (unread: number): void => {
  window.dispatchEvent(new CustomEvent<number>(EVENT, { detail: unread }));
};

export function NoticeBell() {
  const [unread, setUnread] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const read = async () => {
      if (document.visibilityState === "hidden") return;
      const r = await api<{ unread: number }>("GET", "notices/count");
      if (alive) setUnread(r.ok ? r.data.unread : null);
    };
    const told = (e: Event) => setUnread((e as CustomEvent<number>).detail);
    void read();
    const timer = setInterval(() => void read(), EVERY_MS);
    document.addEventListener("visibilitychange", read);
    window.addEventListener(EVENT, told);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
      window.removeEventListener(EVENT, told);
    };
  }, []);

  if (unread === null) return null;
  return (
    <Link
      href="/admin/brioche/avisos"
      aria-label={NOTICES.bell(unread)}
      title={NOTICES.bell(unread)}
      className="relative grid size-9 place-items-center rounded-sm border border-line text-muted hover:border-muted hover:text-text"
      data-testid="brioche-bell"
    >
      <Bell className="size-4" aria-hidden="true" />
      {unread > 0 ? (
        <span
          aria-hidden="true"
          className={cx(
            "absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1",
            "text-[10.5px] font-bold tabular-nums text-on-accent",
          )}
        >
          {bellCount(unread)}
        </span>
      ) : null}
    </Link>
  );
}
