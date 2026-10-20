/**
 * Purpose: the dashboard reads again on its own: every 30 seconds while the tab is visible, and at once when it comes
 *          back, Next renders the page again on the server (router.refresh), so the guard and the indexer's read run
 *          each time and no number is kept in the browser. "Refresh" does the same on demand.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";

const EVERY_MS = 30_000;

export function AutoRefresh() {
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => {
    const again = () => document.visibilityState === "visible" && start(() => router.refresh());
    const timer = window.setInterval(again, EVERY_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [router]);
  return (
    <Button variant="secondary" small onClick={() => start(() => router.refresh())} disabled={pending}>
      <RefreshCw className={cx("size-3.5", pending && "animate-spin")} aria-hidden="true" />
      {pending ? "Refreshing…" : "Refresh"}
    </Button>
  );
}
