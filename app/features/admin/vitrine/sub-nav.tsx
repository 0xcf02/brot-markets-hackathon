/**
 * Purpose: the Vitrine tab's own row of sections: Outreach (the dashboard, /admin/vitrine) and Build log (the weekly
 *          public card, /admin/vitrine/build-log, asked by Lucas on 2026-11-06 to live inside Vitrine). Links that wrap
 *          on a phone, the current one marked with aria-current and the accent, as the Bot-Discord tab's row.
 *          Since 0.2.0 both links keep the campaign on screen (`?c=`), so coming back from the Build log lands on it;
 *          the row reads the URL's query inside a Suspense boundary, and renders without it until then.
 * Version: 0.2.0 (2026-11-07: the links keep ?c=; 0.1.0, the build log)
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06); Vitrine by campaign (2026-11-07)
 */
"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { cx } from "@/components/ui/cx";

export const VITRINE_SECTIONS = [
  { id: "outreach", label: "Outreach", href: "/admin/vitrine" },
  { id: "build-log", label: "Build log", href: "/admin/vitrine/build-log" },
] as const;

/** The page's `?c=` when it is a campaign id, so a link can keep it. */
export const keepCampaign = (href: string, c: string | null) =>
  c && /^[1-9]\d{0,4}$/.test(c) ? `${href}?c=${c}` : href;

function WithCampaign() {
  return <Row c={useSearchParams().get("c")} />;
}

export function VitrineNav() {
  return (
    <Suspense fallback={<Row c={null} />}>
      <WithCampaign />
    </Suspense>
  );
}

function Row({ c }: { c: string | null }) {
  const path = usePathname();
  const current = [...VITRINE_SECTIONS]
    .filter((s) => path === s.href || path.startsWith(`${s.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <nav aria-label="Vitrine sections" className="min-w-0">
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {VITRINE_SECTIONS.map((s) => {
          const here = current?.id === s.id;
          return (
            <li key={s.id}>
              <Link
                href={keepCampaign(s.href, c)}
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
