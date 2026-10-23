/**
 * Purpose: the Bot-Discord tab's own row of sections (copy.ts, SUB_SECTIONS): links that wrap onto a second line on a
 *          phone instead of scrolling the page sideways, the current one marked with aria-current and the accent (the
 *          longest route that is the path or a parent of it, so a meeting's page marks "Meetings").
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cx } from "@/components/ui/cx";
import { DISCORD, SUB_SECTIONS } from "./copy";

export function SubNav() {
  const path = usePathname();
  const current = SUB_SECTIONS.filter((s) => path === s.href || path.startsWith(`${s.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
  return (
    <nav aria-label={DISCORD.nav} className="min-w-0">
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {SUB_SECTIONS.map((s) => {
          const here = current?.id === s.id;
          return (
            <li key={s.id}>
              <Link
                href={s.href}
                aria-current={here ? "page" : undefined}
                className={cx(
                  "inline-flex min-h-9 items-center rounded-sm border px-3 text-[13px] font-medium",
                  "focus-visible:outline-2 focus-visible:outline-accent",
                  here
                    ? "border-accent bg-pressed-bg text-text"
                    : "border-line text-muted hover:bg-row-hover hover:text-text",
                )}
              >
                {s.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
