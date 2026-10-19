/**
 * Purpose: the admin panel's sidebar (a row of tabs under 900 px): every section of sections.ts, the current one
 *          marked with aria-current and the accent; a planned section is not a link (aria-disabled, with its sprint as a
 *          badge), so nothing routes to a screen that does not exist yet.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cx } from "@/components/ui/cx";
import { ADMIN } from "../copy";
import { ADMIN_SECTIONS, sectionOf } from "../sections";

const ITEM =
  "flex min-h-11 shrink-0 items-center gap-2.5 rounded-sm px-3 text-sm font-medium whitespace-nowrap " +
  "focus-visible:outline-2 focus-visible:outline-accent";

export function Sidebar() {
  const current = sectionOf(usePathname());
  return (
    <nav aria-label={ADMIN.shell.nav} className="min-w-0">
      <ul className="m-0 flex list-none gap-1 overflow-x-auto p-0 min-[900px]:flex-col">
        {ADMIN_SECTIONS.map((section) => {
          const Icon = section.icon;
          const here = current?.id === section.id;
          if (section.state === "planned")
            return (
              <li key={section.id}>
                <span aria-disabled="true" className={cx(ITEM, "cursor-not-allowed text-dim")}>
                  <Icon className="size-4" aria-hidden="true" />
                  {section.label}
                  <span className="ml-auto rounded-full border border-line px-1.5 text-[10.5px] text-dim">
                    {ADMIN.planned.badge}
                  </span>
                </span>
              </li>
            );
          return (
            <li key={section.id}>
              <Link
                href={section.href}
                aria-current={here ? "page" : undefined}
                className={cx(
                  ITEM,
                  here
                    ? "bg-pressed-bg text-text shadow-[inset_2px_0_0_var(--accent)]"
                    : "text-muted hover:bg-row-hover",
                )}
              >
                <Icon className={cx("size-4", here && "text-accent")} aria-hidden="true" />
                {section.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
