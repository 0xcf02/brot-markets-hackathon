/**
 * Purpose: the tabs over the wallet's three pages, My entries, My campaigns and My wins (2026-11-14, when My wins
 *          came: "uma aba My Wins"), under each page's head: links, the current one marked for screen readers too
 *          (`aria-current="page"`), in the approved prototype's tab style (`.pg-tabs`).
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/my-entries", label: "My entries" },
  { href: "/my-campaigns", label: "My campaigns" },
  { href: "/my-wins", label: "My wins" },
] as const;

export function MineTabs() {
  const path = usePathname();
  return (
    <nav className="pg-tabs" aria-label="Your wallet">
      {TABS.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={path?.endsWith(tab.href) ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
