/**
 * Purpose: the Pretzel tab's row of sections (copy.ts, SUB_SECTIONS), in the Bot-Discord tab's look: links that wrap
 *          on a phone, the current one (the longest route that is the path or a parent of it) marked with aria-current.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cx } from "@/components/ui/cx";
import { PRETZEL, SUB_SECTIONS } from "./copy";

export function PretzelNav() {
  const path = usePathname();
  const current = SUB_SECTIONS.filter((s) => path === s.href || path.startsWith(`${s.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
  return (
    <nav aria-label={PRETZEL.nav} className="min-w-0">
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {SUB_SECTIONS.map((s) => (
          <li key={s.id}>
            <Link
              href={s.href}
              aria-current={current?.id === s.id ? "page" : undefined}
              className={cx(
                "inline-flex min-h-9 items-center rounded-sm border px-3 text-[13px] font-medium",
                "focus-visible:outline-2 focus-visible:outline-accent",
                current?.id === s.id
                  ? "border-accent bg-pressed-bg text-text"
                  : "border-line text-muted hover:bg-row-hover hover:text-text",
              )}
            >
              {s.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
